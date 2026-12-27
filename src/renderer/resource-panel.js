(() => {
  'use strict';
  const element = (tag, text) => {const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n;};
  const bytes = n => n == null ? 'Unknown' : (n / 1024 ** 3).toFixed(2) + ' GiB';
  function mount(root, {call, base, model, chatId, getPatch, onResult = () => {}, controls}) {
    const status = element('p', 'Checking live hardware constraints…'), affected = element('p'), body = element('div'), errors = element('p');
    const heading = element('h3', 'Live hardware constraints'), evidence = element('details'), evidenceBody = element('div');evidence.append(element('summary','Durable activity evidence and suggestions'),evidenceBody); root.append(heading, status, affected, body, errors,evidence); root.className = 'card resource-assessment';
    const coveragePanel=element('details'),coverageContent=element('pre');coveragePanel.append(element('summary','Logging coverage'),coverageContent);evidence.append(coveragePanel);
    const logView=element('details'),logBody=element('pre'),logKind=element('input'),logLoad=element('button','Load next records'),logReset=element('button','Start from beginning'),logLatest=element('button','Load latest records');let logAfter=0;logKind.placeholder='Exact event kind (optional)';logKind.setAttribute('aria-label','Diagnostic event kind');logView.append(element('summary','Browse diagnostic events'),logKind,logLatest,logLoad,logReset,logBody);root.append(logView);logReset.onclick=()=>{logAfter=0;logBody.textContent='';};const loadLogs=async(latest=false)=>{logLoad.disabled=true;try{const rows=await call('diagnostics-events',{after:latest?0:logAfter,limit:50,latest,...(logKind.value.trim()?{kind:logKind.value.trim()}:{})});if(rows.length)logAfter=rows.at(-1).seq;logBody.textContent=JSON.stringify(rows,null,2);if(!rows.length)logBody.textContent='No further records.';}catch(error){logBody.textContent=error.message;}finally{logLoad.disabled=false;}};logLoad.onclick=()=>loadLogs();logLatest.onclick=()=>loadLogs(true);logKind.onchange=()=>{logAfter=0;logBody.textContent='';};
    let sequence = 0, timer, stopped = false;
    const optimizePanel=element('section'),optimizeStatus=element('p','Choose a workload to review an optimization test.'),optimizeMode=element('select'),optimizeReview=element('button','Optimize connected model'),optimizeRun=element('button','Run reviewed test'),optimizeCancel=element('button','Cancel and restore'),optimizeApply=element('button','Apply and verify improvement'),optimizeRecover=element('button','Acknowledge manual recovery'),optimizePlan=element('p'),optimizeReport=element('details'),optimizeData=element('pre');
    optimizeMode.setAttribute('aria-label','Optimization workload');for(const [value,text]of [['chat','Chat'],['coding','Coding']]){const option=element('option',text);option.value=value;option.selected=value==='chat';optimizeMode.append(option);}
    let reviewedOptimization=null,optimizationRun=null,optimizationActive=false;
    const categoryBox=element('fieldset'),categoryInputs=[],draftType=element('select'),draftRegister=element('button','Register local draft model');categoryBox.append(element('legend','Tuning categories'));
    for(const [key,title]of [['context','Context sizing'],['batch','Batch size'],['microbatch','Microbatch'],['threads','CPU threads'],['kv','KV precision'],['offload','GPU / CPU offload'],['speculation','Speculative decoding']]){const input=element('input'),label=element('label',title+' ');input.type='checkbox';input.value=key;input.checked=true;input.onchange=()=>{reviewedOptimization=null;optimizeRun.hidden=true;};label.append(input);categoryBox.append(label);categoryInputs.push(input);}
    draftType.setAttribute('aria-label','Speculative draft method');for(const [value,text]of [['draft-simple','Smaller draft model'],['draft-mtp','Model-specific MTP draft']]){const option=element('option',text);option.value=value;option.selected=value==='draft-simple';draftType.append(option);}
    draftRegister.onclick=async()=>{try{const r=await call('optimization-draft-register',{base,model,method:draftType.value});if(!r.cancelled){reviewedOptimization=null;optimizeRun.hidden=true;optimizeStatus.textContent=r.verification;}}catch(e){optimizeError(e);}};
    optimizeRun.hidden=optimizeApply.hidden=optimizeRecover.hidden=true;optimizeCancel.disabled=true;
    optimizeReport.append(element('summary','Optimization measurements'),optimizeData);
    optimizePanel.append(element('h4','Optimize this model'),element('p','Tests supported native settings on llama.cpp, Ollama or LM Studio. Measures decode, first-token latency, context headroom and prefill with live resource checks. Context/KV changes rebuild inference caches. KV precision is lossy; synthetic checks cover the tested workload. Starting configuration is restored after testing; Apply is separate.'),optimizeMode,categoryBox,draftType,draftRegister,optimizeReview,optimizeStatus,optimizePlan,optimizeRun,optimizeCancel,optimizeApply,optimizeRecover,optimizeReport);root.append(optimizePanel);
    const optimizeError=e=>{const text=String(e.message||e).replace(/^Error invoking remote method '[^']+': Error: /,'');const messages={optimization_owned_profile_required:'Start an Inferint-managed llama.cpp profile before optimizing.',optimization_approved_cpp_controls_required:'Enable scoped controls on the owned llama.cpp model first.',optimization_calibration_provider_unmapped:'This first optimization provider supports llama.cpp b11960 on Windows with a dedicated NVIDIA GPU.',optimization_explicit_checkpoint_budget_required:'Set the managed launch profile’s context-checkpoint budget to zero before this test (--ctx-checkpoints 0).',optimization_explicit_finite_prompt_cache_required:'Set a finite prompt-cache budget in the managed launch profile (--cache-ram, 0–8192 MiB).',optimization_explicit_reasoning_off_required:'This text-assistance workload requires reasoning disabled in the launch profile (--reasoning off).'};optimizeStatus.textContent=messages[text]||text.replace(/^optimization_/,'').replaceAll('_',' ');};
    function updateOptimization(s){
      if(s?.schema!=='inferint.optimization-status/1'){optimizeReview.disabled=true;return;}
      const r=s.report;optimizationActive=!!s.active;optimizationRun=r?.id||null;
      const methods=s.draftMethods||[];draftRegister.hidden=draftType.hidden=!methods.length;for(const option of draftType.options)option.disabled=!methods.includes(option.value);if(methods.length&&!methods.includes(draftType.value))draftType.value=methods[0];
      optimizeReview.disabled=optimizationActive||!s.healthy;optimizeMode.disabled=optimizationActive;optimizeCancel.disabled=!s.active||s.active.base!==base||s.active.model!==model;
      for(const input of categoryInputs)input.disabled=optimizationActive;draftType.disabled=draftRegister.disabled=optimizationActive;
      optimizeApply.hidden=!(r?.phase==='completed'&&r.applyAvailable);optimizeApply.disabled=optimizationActive;
      optimizeRecover.hidden=r?.phase!=='recovery-required';optimizeRecover.disabled=optimizationActive;
      if(optimizationActive){optimizeRun.hidden=true;optimizeStatus.textContent='Optimization · '+(r?.phase||'running').replaceAll('-',' ')+' · '+(r?.completedSamples||0)+' measured requests';}
      else if(r){optimizeStatus.textContent=r.phase==='completed'?(r.applyAvailable?'Repeated improvement staged. Starting settings restored.':'Tests finished; no improvement is ready to apply.'):(r.phase.replaceAll('-',' ')+(r.code?' · '+r.code.replace(/^optimization_/,'').replaceAll('_',' '):''));if(r.stagingError)optimizeStatus.textContent+=r.stagingError==='optimization_model_corroboration_required'?' · Staging held for fresh local model corroboration. Review the recommendation in Recurring evidence review, or explicitly choose the empirical-only policy there.':' · Staging held: '+r.stagingError.replace(/^optimization_/,'').replaceAll('_',' ');}
      if(r?.phase==='recovery-required')optimizeStatus.textContent+=' · Automatic restart disabled. Inspect the runner, restore the saved launch profile and re-authorize controls before continuing.';
      optimizeData.textContent=r?JSON.stringify(r,null,2):'No optimization measurements yet.';
    }
    async function pollOptimization(){try{updateOptimization(await call('optimization-status',{base,model}));}catch(e){optimizeError(e);optimizeReview.disabled=true;}return optimizationActive;}
    optimizeMode.onchange=()=>{reviewedOptimization=null;optimizeRun.hidden=true;optimizePlan.textContent='';};
    optimizeReview.onclick=async()=>{optimizeReview.disabled=true;try{reviewedOptimization=await call('optimization-preview',{base,model,mode:optimizeMode.value,categories:categoryInputs.filter(i=>i.checked).map(i=>i.value)});const p=reviewedOptimization,description=p.candidates.every(c=>Object.keys(c).length===1&&c.threads)?'Thread candidates: '+p.candidates.map(c=>c.threads).join(', '):'Native candidates: '+p.candidates.map(c=>Object.entries(c).map(([k,v])=>k+'='+v).join(',')).join('; ');optimizePlan.textContent=p.notice+' Context: '+p.contextTokens+' tokens'+(p.minimumContext?' · workload floor '+p.minimumContext:'')+'. Up to '+Math.ceil(p.budgetMs/60000)+' minutes. '+description+'.'+(p.blocked?.length?' Unavailable checks: '+p.blocked.map(b=>b.category+(b.method?' / '+b.method:'')+' — '+b.code.replaceAll('_',' ')).join('; '):'');optimizeRun.hidden=false;optimizeRun.disabled=false;optimizeStatus.textContent='Plan ready for review.';}catch(e){optimizeError(e);}finally{optimizeReview.disabled=false;}};
    optimizeRun.onclick=async()=>{if(!reviewedOptimization)return;optimizeRun.disabled=true;try{await call('optimization-start',{token:reviewedOptimization.token});reviewedOptimization=null;optimizeRun.hidden=true;await pollOptimization();}catch(e){optimizeError(e);optimizeRun.disabled=false;}};
    optimizeCancel.onclick=async()=>{optimizeCancel.disabled=true;try{await call('optimization-cancel',{id:optimizationRun});optimizeStatus.textContent='Cancelling; waiting for the starting profile to be restored…';}catch(e){optimizeError(e);}};
    optimizeApply.onclick=async()=>{optimizeApply.disabled=true;try{await call('optimization-apply',{id:optimizationRun});await pollOptimization();}catch(e){optimizeError(e);optimizeApply.disabled=false;}};
    optimizeRecover.onclick=async()=>{try{await call('optimization-recovery-acknowledge',{id:optimizationRun});await pollOptimization();}catch(e){optimizeError(e);}};
    const baselinePanel=element('section'),baselineStatus=element('p','Baseline measurement has not been run.'),baselineReport=element('details'),baselineData=element('pre'),baselineStart=element('button','Measure current baseline'),baselineCancel=element('button','Cancel baseline');let baselineRun=null;
    baselineStart.disabled=true;baselineCancel.disabled=true;baselineReport.append(element('summary','Stored baseline report'),baselineData);
    baselinePanel.append(element('h4','Current configuration baseline'),element('p','Runs one warm-up and six short requests on a scoped local llama.cpp model, for up to three minutes. The model is reserved during measurement. Engine settings stay unchanged; prompt caches can change. This report measures current performance and does not qualify an optimization.'),baselineStatus,baselineStart,baselineCancel,baselineReport);root.append(baselinePanel);
    function updateBaseline(s){
      if(!s||s.schema!=='inferint.baseline-status/1'){baselineStatus.textContent='Baseline measurement unavailable.';baselineStart.disabled=baselineCancel.disabled=true;return;}
      baselineRun=s.active?.id||null;baselineStart.disabled=!!s.active||!s.healthy;baselineCancel.disabled=!s.active||s.active.base!==base||s.active.model!==model;
      const r=s.report;baselineStatus.textContent=s.active?'Baseline running · '+s.active.completedSamples+'/6 samples':r?.state==='completed'?'Baseline complete · median server decode '+r.summary.serverDecodeTokensPerSecond.toFixed(1)+' tokens/s · first visible output '+r.summary.ttftMs.toFixed(0)+' ms':r?'Baseline '+r.state+(r.code?' · '+r.code.replaceAll('_',' '):''):'Baseline measurement has not been run.';baselineData.textContent=r?JSON.stringify(r,null,2):'No stored report.';
    }
    baselineStart.onclick=async()=>{baselineStart.disabled=true;try{await call('optimization-baseline-start',{base,model});updateBaseline(await call('optimization-baseline-status',{base,model}));}catch(e){errors.textContent=e.message;baselineStart.disabled=false;}};
    baselineCancel.onclick=async()=>{baselineCancel.disabled=true;try{await call('optimization-baseline-cancel',{id:baselineRun});updateBaseline(await call('optimization-baseline-status',{base,model}));}catch(e){errors.textContent=e.message;}};
    const schedulePanel=element('section'),scheduleStatus=element('p','Checking recurring review schedule…'),scheduleHistory=element('details'),scheduleHistoryBody=element('div');
    const enabled=element('input'),interval=element('input'),autoStage=element('input'),useModel=element('input'),useWeb=element('input'),sourceChat=element('select'),saveSchedule=element('button','Save review schedule'),runReview=element('button','Run review now'),reloadSchedule=element('button','Reload schedule');
    enabled.type=autoStage.type=useModel.type=useWeb.type='checkbox';enabled.checked=autoStage.checked=useModel.checked=true;useWeb.checked=false;interval.type='number';interval.min='1';interval.max='1440';interval.step='1';interval.value='15';interval.setAttribute('aria-label','Evidence review interval in minutes');sourceChat.setAttribute('aria-label','Optional source conversation');const noChat=element('option','Runtime evidence only');noChat.value='';sourceChat.append(noChat);
    let scheduleDirty=false,editingRevision=null,sourceValue='',activeSchedulePolicy=null;
    for(const input of [enabled,interval,autoStage,useModel,useWeb,sourceChat]){input.disabled=true;input.oninput=input.onchange=()=>{scheduleDirty=true;};}
    sourceChat.oninput=sourceChat.onchange=()=>{sourceValue=sourceChat.value || '';scheduleDirty=true;};
    saveSchedule.disabled=runReview.disabled=true;
    const label=(text,input)=>{const n=element('label',text);n.append(input);return n;};
    scheduleHistory.append(element('summary','Recent scheduled review runs'),scheduleHistoryBody);schedulePanel.append(element('h4','Recurring evidence review'),scheduleStatus,label('Enable recurring reviews ',enabled),label('Interval (minutes) ',interval),label('Automatically stage validated improvements ',autoStage),label('Add local model corroboration ',useModel),label('Use enabled public web research (provider quota applies) ',useWeb),label('Optional memory/history context ',sourceChat),saveSchedule,runReview,reloadSchedule,element('p','Runs while InferInt is open and the model is idle. A local model may review cited evidence; its opinion does not replace measured validation. Reviews do not apply settings.'),scheduleHistory);evidence.append(schedulePanel);
    const advisoryPanel=element('details'),advisoryBody=element('div'),advisoryNote=element('p'),advisoryCreate=element('button','Create benchmark research task'),advisoryStatus=element('p');
    advisoryNote.textContent='Archived benchmark-research notes matching this model, engine and hardware. Advisory context for a reviewer only — never evidence, and it never gates staging or restarts.';
    advisoryCreate.onclick=async()=>{
      advisoryCreate.disabled=true;advisoryStatus.textContent='';
      try{
        const review=await call('automations-benchmark-research-preview',{base,model,chatId});
        const result=await call('automations-create',{token:review.token});
        if(result.cancelled)advisoryStatus.textContent='Creation cancelled.';
        else{advisoryStatus.textContent='Benchmark research task approved. It runs on schedule and archives identity-tagged notes.';await loadAdvisory();}
      }catch(e){advisoryStatus.textContent=String(e.message||e);}
      finally{advisoryCreate.disabled=false;}
    };
    advisoryPanel.append(element('summary','Benchmark research (advisory)'),advisoryNote,advisoryCreate,advisoryStatus,advisoryBody);
    evidence.append(advisoryPanel);
    async function loadAdvisory(){
      try{
        const r=await call('optimization-benchmark-advisory',{base,model});
        if(stopped)return;
        advisoryBody.replaceChildren();
        const entries=Array.isArray(r.entries)?r.entries:[];
        if(!entries.length){advisoryBody.append(element('p','No archived benchmark research yet for '+(r.model||'this target')+'. A recurring benchmark-research task starts building context as its fires complete.'));return;}
        advisoryBody.append(element('small','Identity: '+JSON.stringify(r.identity||{})));
        for(const e of entries){
          const row=element('article');
          row.append(element('strong',e.title||e.file),element('p',(e.date||'undated')+(Number.isFinite(e.ageDays)?' · '+e.ageDays+' days ago':'')+(e.stale?' · stale':'')));
          advisoryBody.append(row);
        }
      }catch(e){if(!stopped)advisoryBody.replaceChildren(element('p','Benchmark research feed is unavailable.'));}
    }
    call('optimization-review-contexts',{}).then(rows=>{if(stopped||!Array.isArray(rows))return;for(const row of rows){const option=element('option',row.title);option.value=row.id;sourceChat.append(option);}for(const option of sourceChat.querySelectorAll('option'))option.selected=option.value===sourceValue;}).catch(()=>{});
    function updateSchedule(s){
      if(!s?.policy){scheduleStatus.textContent='Review schedule unavailable';saveSchedule.disabled=runReview.disabled=true;return;}
      activeSchedulePolicy=s.policy;
      scheduleStatus.textContent=s.phase+' · '+(s.policy.enabled?'Every '+s.policy.intervalMinutes+' minutes · Next: '+new Date(s.nextDueAt).toLocaleString():'Recurring reviews paused')+(s.lastRun?' · Last: '+s.lastRun.state:'');
      if(!scheduleDirty){enabled.checked=s.policy.enabled;interval.value=String(s.policy.intervalMinutes);autoStage.checked=s.policy.stageValidated;useModel.checked=s.policy.modelReview!==false;useWeb.checked=!!s.policy.useWeb;sourceValue=s.policy.sourceChatId || '';for(const option of sourceChat.querySelectorAll('option'))option.selected=option.value===sourceValue;editingRevision=s.revision;}else if(editingRevision!==s.revision)scheduleStatus.textContent+=' · Schedule changed; reload before saving.';
      for(const input of [enabled,interval,autoStage,useModel,useWeb,sourceChat])input.disabled=!s.healthy;saveSchedule.disabled=!s.healthy;runReview.disabled=!s.healthy||!s.policy.enabled||s.phase==='running';
      scheduleHistoryBody.replaceChildren();for(const r of s.history || [])scheduleHistoryBody.append(element('p',new Date(r.at).toLocaleString()+' · '+r.kind.split('.').at(-1)+(r.code?' · '+r.code:'')));
    }
    saveSchedule.onclick=async()=>{saveSchedule.disabled=true;try{const s=await call('optimization-review-configure',{expectedRevision:editingRevision,policy:{enabled:enabled.checked,intervalMinutes:Number(interval.value),stageValidated:autoStage.checked,modelReview:useModel.checked,useWeb:useWeb.checked,sourceChatId:sourceChat.value || null}});scheduleDirty=false;updateSchedule(s);}catch(e){errors.textContent=e.message;saveSchedule.disabled=false;}};
    reloadSchedule.onclick=async()=>{try{scheduleDirty=false;updateSchedule(await call('optimization-review-status',{}));}catch(e){errors.textContent=e.message;}};
    runReview.onclick=async()=>{runReview.disabled=true;try{const r=await call('optimization-review-run',{});updateSchedule(r.status);}catch(e){errors.textContent=e.message;runReview.disabled=false;}};
    function updateLimits(result) {
      if (!controls) return;
      for (const [key, range] of Object.entries(result.ranges)) {
        const field = [...controls.querySelectorAll('[data-setting-id]')].find(f => f.dataset.settingId === key); if (!field) continue;
        const inputs = field.querySelectorAll('input[type="range"],input[type="number"]');
        for (const input of inputs) {
          if (!input.dataset.originalMax) input.dataset.originalMax = input.max;
          const maximum = range.max == null ? Number(input.dataset.originalMax) : range.max;
          input.max = String(maximum); input.title = range.status + ' resource envelope; the requested draft is not rewritten.';
          if (field.controlDefinition) field.controlDefinition.max = maximum;
          const label = field.querySelector('.slider-bounds span:last-child'); if (label) label.textContent = String(maximum);
        }
        let line = field.querySelector('.resource-limit'); if (!line) {line = element('small'); line.className = 'resource-limit muted'; field.append(line);}
        line.textContent = 'Live resource envelope: ' + (range.max == null ? 'Unknown' : 'up to ' + range.max.toLocaleString()) + ' · ' + range.status;
      }
    }
    async function refresh() {
      const seq = ++sequence, patch = {...getPatch()}, key = JSON.stringify(patch);
      if(await pollOptimization()){baselineStart.disabled=true;return;}
      try {
        const response = await call('config-evaluate', {base, model, patch});
        if (stopped || !root.isConnected || seq !== sequence || key !== JSON.stringify(getPatch())) return;
        const result = response.constraints; errors.textContent = '';
        status.textContent = 'Supported: ' + (result.supported == null ? 'Unknown' : result.supported ? 'Yes' : 'No') + ' · Feasible now: ' + result.feasibility + ' · Manageable: ' + (result.manageable ? 'Yes' : 'No');
        affected.textContent = result.affected.length ? 'Recalculated: ' + result.affected.join(', ') : 'Context, KV placement, concurrency and physical memory budgets evaluated together.';
        body.replaceChildren(); const table = element('table'), header = element('tr');
        for (const label of ['Physical memory pool', 'Protected budget', 'Known peak estimate', 'Reserve']) header.append(element('th', label)); table.append(header);
        for (const pool of result.pools) {const row = element('tr'); for (const text of [pool.id, bytes(pool.usableBytes), bytes(pool.estimatedPeakBytes), bytes(pool.reserveBytes)]) row.append(element('td', text)); table.append(row);}
        body.append(table, element('p', 'Default reserve: ' + Math.round(result.policy.reserveFraction * 100) + '%. Platform safety floors cannot be reduced. Estimates are not full-context quality or allocation qualification.'));
        for (const reason of [...result.violations, ...result.unknowns]) body.append(element('p', reason.code + ': ' + reason.message));
        if (result.requiredGates.length) body.append(element('p', 'Validation still required: ' + result.requiredGates.join(', ')));
        const details = element('details'); details.append(element('summary', 'Observation sources and configuration fingerprint'), element('pre', JSON.stringify({snapshotId: response.inventory.id, fingerprints: result.fingerprints, observations: response.inventory.observations}, null, 2))); body.append(details);
        updateLimits(result); onResult(result);
        const logging=await Promise.allSettled([call('diagnostics-status',{}),call('optimization-suggestions',{}),call('optimization-review-status',{}),call('optimization-baseline-status',{base,model})]);
        if(stopped||seq!==sequence||!root.isConnected)return;evidenceBody.replaceChildren();
        const health=logging[0].status==='fulfilled'?logging[0].value:null;
        evidenceBody.append(element('p',health?.healthy?'Durable activity records: '+health.events.toLocaleString()+' · metadata only · no automatic deletion.':'Activity evidence is unavailable or has a storage gap. Data-backed staging is blocked.'));
        coverageContent.textContent=JSON.stringify(health?.coverage||{},null,2);
        const recommendations=logging[1].status==='fulfilled'&&Array.isArray(logging[1].value)?logging[1].value:[];
        updateSchedule(logging[2].status==='fulfilled'?logging[2].value:null);
        updateBaseline(logging[3].status==='fulfilled'?logging[3].value:null);
        loadAdvisory();
        for(const r of recommendations.filter(r=>r.base===base&&r.model===model)){
          const row=element('article');row.append(element('strong',r.state+' · '+r.code),element('p',r.summary),element('small','Evidence: '+r.evidenceIds.join(', ')));
          if(r.patch)row.append(element('pre',JSON.stringify(r.patch,null,2)));
          if(r.modelSignal){row.append(element('p','Model signal: '+r.modelSignal.status+' · '+r.modelSignal.assessment),element('p',r.modelSignal.summary));const report=element('button','Inspect model review sources');report.onclick=async()=>{try{const m=await call('optimization-model-review-report',{id:r.modelSignal.id}),details=element('details');details.open=true;details.append(element('summary','Corroboration and source coverage'),element('p',m.summary),element('p','Reasons: '+m.reasonCodes.map(c=>c.replaceAll('_',' ')).join(', ')),element('p','Suggested checks: '+m.checkCodes.map(c=>c.replaceAll('_',' ')).join(', ')));for(const source of m.sources){const read=element('button','Read '+source.id+' · '+source.kind+' · '+source.quality);read.onclick=async()=>{read.disabled=true;try{const value=await call('optimization-model-review-source',{reviewId:m.id,sourceId:source.id});details.append(element('pre',JSON.stringify(value,null,2)));}catch(e){errors.textContent=e.message;read.disabled=false;}};details.append(read);}details.append(element('pre',JSON.stringify(m,null,2)));row.append(details);report.disabled=true;}catch(e){errors.textContent=e.message;}};row.append(report);}
          if(r.state==='validated'||r.needsReevaluation){const stage=element('button',r.needsReevaluation?'Re-evaluate staged improvement':'Stage validated improvement');stage.disabled=!health?.healthy||!!activeSchedulePolicy?.modelReview&&(!r.modelSignal||r.modelSignal.status!=='completed'||r.modelSignal.assessment!=='supports'||r.modelSignal.hold);stage.onclick=async()=>{stage.disabled=true;try{await call('optimization-suggestion-stage',{id:r.id});await refresh();}catch(e){errors.textContent=e.message;stage.disabled=false;}};row.append(stage);}
          if(r.state==='staged')row.append(element('p',r.needsReevaluation?'Saved proposal needs a fresh preflight before application. Running settings have not been changed.':'Staged for review. Running settings have not been changed.'));
          evidenceBody.append(row);
        }
      } catch (error) {if (seq === sequence) {errors.textContent = error.message; status.textContent = 'Resource feasibility: Unknown — evaluation unavailable'; onResult({feasibility: 'unknown'});}}
    }
    const policy = element('label', 'Memory reserve (%) '), reserve = element('input'), save = element('button', 'Save reserve policy');
    reserve.type = 'number'; reserve.min = '0'; reserve.max = '90'; reserve.value = '20'; reserve.setAttribute('aria-label', 'Memory reserve percentage'); policy.append(reserve, save); root.append(policy);
    call('resource-policy', {}).then(p => {if (!stopped) reserve.value = String(p.reserveFraction * 100);}).catch(() => {});
    save.onclick = async () => {try {const p = await call('resource-policy', {}); await call('resource-policy', {policy: {...p, reserveFraction: Number(reserve.value) / 100}}); await refresh();} catch (e) {errors.textContent = e.message;}};
    const controller = {schedule() {sequence++; clearTimeout(timer); timer = setTimeout(refresh, 180);}, refresh, stop() {stopped = true; clearTimeout(timer); clearInterval(poll);}};
    const poll = setInterval(() => {if (!root.isConnected) controller.stop(); else if (!root.closest('.view')?.hidden) refresh();}, 5000);
    controller.schedule(); return controller;
  }
  function mountNative(root,{call,base,model,catalog}) {
    const title=element('h3','Native settings'),description=element('p','Review and save native settings, then review their apply operation. Request settings affect future Inferint requests. Startup/environment changes restart an Inferint-managed runner. Ollama model parameters create a separate model profile. Apply these scope groups separately. Unknown values can be saved; applying requires an adapter mapping.'),editor=element('textarea'),review=element('button','Review native settings'),stage=element('button','Stage native settings'),launchArguments=element('button','Use current launch arguments'),previewApply=element('button','Review saved draft for apply'),apply=element('button','Apply reviewed settings'),status=element('p'),report=element('pre'),saved=element('pre'),definitions=element('details');
    editor.setAttribute('aria-label','Native settings JSON');editor.rows=14;editor.style.width='100%';editor.value=JSON.stringify(Object.fromEntries(catalog.scopes.map(scope=>[scope,{}])),null,2);stage.disabled=true;previewApply.disabled=true;apply.disabled=true;definitions.append(element('summary','Adapter settings catalog'),element('pre',JSON.stringify(catalog,null,2)));root.append(title,description,editor,launchArguments,review,stage,previewApply,apply,status,report,element('h4','Saved native draft'),saved,definitions);
    let stopped=false,dirty=false,sequence=0,evaluated=null,evaluatedText=null,currentDraft=null,applyPlan=null;
    const showSaved=draft=>{currentDraft=draft;applyPlan=null;apply.disabled=true;previewApply.disabled=!draft||draft.phase!=='staged'||dirty;saved.textContent=draft?JSON.stringify({kind:draft.kind,version:draft.version,phase:draft.phase,needsReevaluation:draft.needsReevaluation,native:draft.native},null,2):'No saved native draft.';};
    editor.oninput=()=>{dirty=true;sequence++;evaluated=null;applyPlan=null;apply.disabled=true;previewApply.disabled=true;stage.disabled=true;status.textContent='Draft changed. Review before staging.';};
    launchArguments.onclick=async()=>{const seq=++sequence,text=editor.value;launchArguments.disabled=true;try{const result=await call('config-native-launch',{base,model});if(stopped||seq!==sequence||editor.value!==text)return;editor.value=JSON.stringify(result.native,null,2);editor.dispatchEvent(new Event('input'));status.textContent=result.note+' Edit the arguments, then review and stage.';}catch(error){if(!stopped&&seq===sequence)status.textContent=error.message;}finally{if(!stopped)launchArguments.disabled=false;}};
    review.onclick=async()=>{const seq=++sequence,text=editor.value;review.disabled=true;stage.disabled=true;try{const native=JSON.parse(text),result=await call('config-evaluate',{base,model,patch:{native}});if(stopped||seq!==sequence||editor.value!==text)return;evaluated=result;evaluatedText=text;report.textContent=JSON.stringify(result.settings,null,2);status.textContent='Reviewed '+result.settings.length+' native settings. Resource feasibility and live-server acceptance remain unverified.';stage.disabled=!result.settings.length&&!(Object.keys(result.native).length===1&&result.native.request);}catch(error){if(!stopped&&seq===sequence)status.textContent=error.message;}finally{if(!stopped)review.disabled=false;}};
    stage.onclick=async()=>{if(!evaluated||editor.value!==evaluatedText)return;const seq=sequence;stage.disabled=true;try{const draft=await call('config-stage',{base,model,config:{native:JSON.parse(evaluatedText)},expectedSnapshotId:evaluated.snapshotId});if(stopped)return;if(seq===sequence)dirty=false;showSaved(draft);status.textContent=seq===sequence?'Native draft saved. Review its apply operation next.':'Previous reviewed draft saved; current edits still need review.';}catch(error){if(!stopped)status.textContent=error.message;}};
    previewApply.onclick=async()=>{if(!currentDraft||dirty)return;const seq=++sequence;apply.disabled=true;previewApply.disabled=true;try{const plan=await call('config-native-preview',{base,model,draftId:currentDraft.id});if(stopped||seq!==sequence||dirty)return;applyPlan=plan;report.textContent=JSON.stringify(plan,null,2);status.textContent='Apply reviewed. '+plan.warnings.join(' ');apply.disabled=false;}catch(error){if(!stopped&&seq===sequence)status.textContent=error.message;}finally{if(!stopped&&!dirty)previewApply.disabled=false;}};
    apply.onclick=async()=>{if(!applyPlan||dirty)return;const seq=sequence,token=applyPlan.token;applyPlan=null;apply.disabled=true;previewApply.disabled=true;try{const result=await call('config-native-apply',token);if(stopped)return;if(result.cancelled){status.textContent='Apply cancelled. Review again to continue.';return;}const latest=await call('config-status',{base,model});if(stopped)return;showSaved(latest.nativeDraft);status.textContent=result.acceptance||'Native settings applied.';}catch(error){if(!stopped)status.textContent=error.message;}finally{if(!stopped&&seq===sequence)previewApply.disabled=dirty||currentDraft?.phase!=='staged';}};
    call('config-status',{base,model}).then(result=>{if(stopped)return;showSaved(result.nativeDraft);if(result.nativeDraft&&!dirty)editor.value=JSON.stringify(result.nativeDraft.native,null,2);}).catch(error=>{if(!stopped)status.textContent=error.message;});
    return {target:base+'|'+model,get dirty(){return dirty;},
      suggestContext(size){
        if(stopped||!Number.isSafeInteger(size)||size<512)return;
        editor.scrollIntoView({block:'nearest'});
        if(dirty||currentDraft){status.textContent='Existing draft retained. Review request.num_ctx for a window of '+size+' tokens.';return;}
        const value=JSON.parse(editor.value);
        value.request={...value.request,num_ctx:size};
        editor.value=JSON.stringify(value,null,2);
        editor.dispatchEvent(new Event('input'));
        status.textContent='Suggested request context added to the draft. Review memory requirements before applying.';
        editor.focus();
      },
      stop(){stopped=true;sequence++;}};
  }
  window.InferintResources = {mount,mountNative};
})();
