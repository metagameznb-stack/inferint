# Inferint Windows alpha @@ALPHA_BUILD@@

This is a portable evaluation copy. Extract the entire ZIP into a writable folder,
then open **Start-Alpha.cmd**. Keep the `app` folder beside the launcher. Do not run
from inside the ZIP. No developer checkout, Node.js or Python installation is needed.
Windows may identify this unsigned preview as an unknown publisher; your organization's
software policy still applies. It is not a signed production installer.

## Your first conversation

1. Start your usual inference server, then open the alpha. Discovery looks for local
   running servers. Review and approve the intended connection.
2. If no server is running, choose its installed executable. For llama.cpp, choose
   a compatible chat GGUF model and review the launch settings before starting it.
   A CPU llama.cpp engine is included at `app/resources/embeddings/qwen3/cpu/llama-server.exe`;
   use your own **chat** model with that engine. The bundled embedding model is not a chat model.
3. Select a model and send a short message. Then try an attachment in the same chat.
4. Close the alpha, reopen it with the same launcher, and check the conversation remains.

A remote HTTPS server can be entered explicitly with its own credentials. Credentials
are not included in this package. Drivers and external chat servers/models are not
silently installed or downloaded. Bundled speech, OCR, vision, embedding and motion
resources travel with this copy. Hardware and model compatibility still apply.

## Data and isolation

Your alpha conversations/settings live in `%LOCALAPPDATA%\Inferint-Alpha\@@ALPHA_BUILD@@`.
The alpha does not import production data, register the production notification shortcut,
enable startup or reboot Windows. Stop owned runners before removing an alpha profile.
To reset the alpha, close it and rename that data folder; keep it if you want your history.
The same alpha launcher on this Windows account reuses that alpha profile.

## Capacity and safe testing

Pilot target: Windows 11 x64. Plan around 20 GB of free disk for ZIP, extraction and
temporary files, plus separate space for chat models. Actual memory needs depend on
the model/context/backend. Start with a small model, short context and one loaded
runner. CPU fallbacks are slower. GPU support depends on compatible drivers and the
bundled runtime; this package does not prove support for every GPU.

Open `SUPPORT_MATRIX.md` for connection, staging, control and experimental limits.
An accepted setting does not prove the server used it. In particular, speculative
decoding/MTP and extended context need model-specific measurements.

## Verify and report

The adjacent ZIP checksum verifies the download. From an ordinary PowerShell terminal,
run `& '.\Verify-Alpha.ps1'` in the extracted folder if your policy permits local scripts.
This reads every payload file, so it can take a few minutes. Do not change machine
execution policy just to run it. Checksums detect corruption; this preview is unsigned.

For the optional bounded CPU onboarding/restart check, run:

```powershell
& '.\Validate-Alpha.ps1' -Model 'C:\Models\small-compatible-chat.gguf'
```

Use Qwen3.5-0.8B Q4 for the supplied qualification recipe. Native file selections and
confirmations are simulated in that check; discovery, UI/IPC, CPU inference, process
control and saved conversation restart are real. It uses its own marked test profile
and stops its owned server. It never certifies another PC automatically.

When reporting a problem, include the build, Windows version, RAM/GPU, server version,
model name, steps and the displayed error. Review logs and files for private content
before sharing. Do not send API keys or whole conversation folders by default.

## Remaining qualification

Same-host isolated-profile tests and relocated payload checks are distinct from an
independent clean Windows PC. Physical-machine acceptance, driver variation, microphone/
camera permissions and real organization policies require testers' machines. No
reboot/start-on-boot acceptance is implied by this package.

Third-party notices are in `THIRD_PARTY_NOTICES`; original application/runtime notices
also remain inside `app`. This private preview does not grant a public source license
to Inferint. Third-party components retain their respective terms.
