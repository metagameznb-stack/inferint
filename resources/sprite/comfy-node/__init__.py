"""Pinned, local-only BK-SDM-Tiny anchor generation and offline sprite rig.

Installed into a separate ComfyUI base directory by prepare-tiny-sprite.cjs.
No downloaded Python/model repository code is executed, and no weights remain
resident after a request. The model's supplied safety checker remains enabled.
"""
import gc
import hashlib
import json
import math
import os
import time
import uuid
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps

from .rig import assemble, matte


def model_config():
    config = json.loads((Path(__file__).parent / "model-root.json").read_text(encoding="utf-8"))
    if config.get("schema") != "inferint.sprite-local-model/1":
        raise ValueError("Prepare the pinned sprite model first")
    directory = Path(config["modelDirectory"])
    for pin in config["lock"]["files"]:
        relative = Path(pin["file"])
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError("Invalid pinned model path")
        file = directory / relative
        if file.is_symlink() or not file.is_file() or file.stat().st_size != pin["bytes"]:
            raise ValueError("Missing/changed sprite model component: " + pin["file"])
        digest = hashlib.sha256()
        with file.open("rb") as stream:
            for chunk in iter(lambda: stream.read(4*1024*1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != pin["sha256"]:
            raise ValueError("Sprite model pin failed: " + pin["file"])
    return config, directory


def reference_image(tensor, mask=None):
    if tensor.ndim != 4 or tensor.shape[0] != 1 or tensor.shape[-1] not in [3, 4]:
        raise ValueError("Each reference must be one RGB/RGBA image")
    h, w = int(tensor.shape[1]), int(tensor.shape[2])
    if h*w > 16*1024*1024 or max(h, w) > 12000:
        raise ValueError("Reference exceeds its decoded-pixel budget")
    pixels = np.clip(tensor[0].detach().float().cpu().numpy()*255, 0, 255).astype(np.uint8)
    image = Image.fromarray(pixels).convert("RGBA")
    if mask is not None:
        values = mask.detach().float().cpu().numpy()
        if values.ndim == 3:
            values = values[0]
        if values.shape == (h, w) and values.max() > 0:
            image.putalpha(Image.fromarray(np.clip((1-values)*255, 0, 255).astype(np.uint8)))
    image.thumbnail((512, 512), Image.Resampling.LANCZOS)
    image, method = matte(image)
    box = image.getchannel("A").getbbox()
    if box is None:
        raise ValueError("No visible reference foreground")
    crop = image.crop(box)
    crop.thumbnail((420, 460), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (512, 512), (218, 218, 218))
    canvas.paste(crop, ((512-crop.width)//2, 488-crop.height), crop)
    # Prefer a clean, centered reference; never average incompatible identities.
    score = float(np.asarray(crop.getchannel("A"), dtype=np.float32).mean()) * crop.width * crop.height
    return canvas, score, method


class InferintTinySpriteSheet:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "reference": ("IMAGE",),
            "text": ("STRING", {"multiline": True}),
            "width": ("INT", {"default": 1024, "min": 1024, "max": 1024}),
            "height": ("INT", {"default": 512, "min": 512, "max": 512}),
            "seed": ("INT", {"default": 271828, "min": 0, "max": 2147483647}),
            "steps": ("INT", {"default": 24, "min": 8, "max": 32}),
            "strength": ("FLOAT", {"default": .38, "min": .15, "max": .55, "step": .01}),
            "compute": (["gpu", "cpu"],),
            "eyes_y": ("FLOAT", {"default": .36, "min": .05, "max": .95, "step": .01}),
            "mouth_y": ("FLOAT", {"default": .61, "min": .05, "max": .95, "step": .01}),
            "eye_spacing": ("FLOAT", {"default": .18, "min": .05, "max": .35, "step": .01}),
        }, "optional": {
            "reference_mask": ("MASK",), "reference2": ("IMAGE",), "mask2": ("MASK",),
            "reference3": ("IMAGE",), "mask3": ("MASK",), "reference4": ("IMAGE",), "mask4": ("MASK",),
        }}

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "generate"
    CATEGORY = "Inferint/local sprite"
    DESCRIPTION = "One pinned tiny-model anchor, then offline pixel animation. Face guides may need adjustment."

    def generate(self, reference, text, width, height, seed, steps, strength, compute, eyes_y, mouth_y, eye_spacing,
                 reference_mask=None, reference2=None, mask2=None, reference3=None, mask3=None, reference4=None, mask4=None):
        if (width, height) != (1024, 512) or not 8 <= steps <= 32 or not .15 <= strength <= .55 or compute not in ["gpu", "cpu"]:
            raise ValueError("Sprite workflow settings exceed the fixed bounded recipe")
        from diffusers import StableDiffusionImg2ImgPipeline, DPMSolverMultistepScheduler
        import comfy.model_management
        import comfy.utils

        config, directory = model_config()
        device = "cuda" if compute == "gpu" else "cpu"
        receipt = {"schema": "inferint.tiny-sprite-run/1", "id": str(uuid.uuid4()), "model": config["lock"]["id"],
                   "revision": config["lock"]["revision"], "compute": compute, "steps": steps, "strength": strength,
                   "seed": seed, "safetyCheckerRetained": True, "status": "running"}
        started = time.perf_counter()
        pipe = None
        try:
            if device == "cuda":
                if not torch.cuda.is_available():
                    raise ValueError("CUDA is unavailable; use an explicitly CPU-configured workflow")
                free, total = torch.cuda.mem_get_info()
                receipt["freeVramBefore"] = free
                receipt["allocatedVramBefore"] = torch.cuda.memory_allocated()
                if free < 4608*1024**2:
                    raise ValueError("At least 4.5 GiB of currently free VRAM is required")
                torch.cuda.reset_peak_memory_stats()
            candidates = [reference_image(reference, reference_mask)]
            for image, mask in [(reference2, mask2), (reference3, mask3), (reference4, mask4)]:
                if image is not None:
                    candidates.append(reference_image(image, mask))
            selected = max(range(len(candidates)), key=lambda i: candidates[i][1])
            prepared = candidates[selected][0]
            receipt["referenceCount"] = len(candidates)
            receipt["selectedReference"] = selected
            receipt["referenceMatte"] = candidates[selected][2]
            dtype = torch.float16 if device == "cuda" else torch.float32
            pipe = StableDiffusionImg2ImgPipeline.from_pretrained(str(directory), torch_dtype=dtype, variant="fp16",
                        use_safetensors=True, local_files_only=True, low_cpu_mem_usage=False)
            if pipe.safety_checker is None:
                raise ValueError("The pinned model safety checker is missing")
            pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)
            pipe.vae.enable_slicing()
            pipe = pipe.to(device)
            progress = comfy.utils.ProgressBar(max(1, int(steps*strength)))
            def step_callback(_pipe, _step, _timestep, values):
                comfy.model_management.throw_exception_if_processing_interrupted()
                progress.update(1)
                return values
            inference_started = time.perf_counter()
            with torch.inference_mode():
                output = pipe(prompt=str(text)[:1500], negative_prompt="photorealistic, blurry, text, collage, duplicate character, multiple views",
                    image=prepared, strength=float(strength), num_inference_steps=int(steps), guidance_scale=5.5,
                    generator=torch.Generator(device=device).manual_seed(int(seed)), callback_on_step_end=step_callback,
                    callback_on_step_end_tensor_inputs=[])
            receipt["inferenceSeconds"] = time.perf_counter()-inference_started
            if output.nsfw_content_detected and any(output.nsfw_content_detected):
                raise ValueError("The model safety checker rejected the generated anchor")
            image = output.images[0]
            if np.asarray(image).std() < 2:
                raise ValueError("The model returned an empty/invalid anchor")
            sheet, rig = assemble(image, float(eyes_y), float(mouth_y), float(eye_spacing))
            receipt.update(rig)
            receipt["status"] = "complete"
            return {"ui": {"inferint_sprite": [{"model": config["lock"]["id"], **rig}]},
                    "result": (torch.from_numpy(np.asarray(sheet).astype(np.float32).copy()/255).unsqueeze(0),)}
        except Exception as error:
            receipt["status"] = "failed"
            receipt["error"] = type(error).__name__ + ": " + str(error)[:700]
            raise
        finally:
            if pipe is not None:
                # Move modules directly: no inference is attempted on half-precision
                # CPU weights, and tracebacks cannot leave those weights on the GPU.
                for component in pipe.components.values():
                    if isinstance(component, torch.nn.Module):
                        component.to("cpu")
            pipe = None
            gc.collect()
            if device == "cuda" and torch.cuda.is_available():
                receipt["peakVramAllocated"] = torch.cuda.max_memory_allocated()
                receipt["peakVramReserved"] = torch.cuda.max_memory_reserved()
                torch.cuda.empty_cache()
                receipt["allocatedVramAfter"] = torch.cuda.memory_allocated()
                receipt["freeVramAfter"] = torch.cuda.mem_get_info()[0]
            receipt["weightsUnloadedAfterRequest"] = True
            receipt["totalSeconds"] = time.perf_counter()-started
            target = Path(config["receiptDirectory"])
            target.mkdir(parents=True, exist_ok=True)
            (target / (receipt["id"]+".json")).write_text(json.dumps(receipt, indent=2), encoding="utf-8")


NODE_CLASS_MAPPINGS = {"InferintTinySpriteSheet": InferintTinySpriteSheet}
NODE_DISPLAY_NAME_MAPPINGS = {"InferintTinySpriteSheet": "Inferint tiny sprite sheet (local, unload after creation)"}
