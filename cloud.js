// Authentication is a UI gate; database policies enforce approval and ownership.
const byId = id => document.getElementById(id);
const message = text => { byId('accountMessage').textContent = text; };
const noticeVersion = '2026-11-11-v2';
const config = window.CLEANQUOTE_CLOUD || {};
let client, account, revision = 0, payload = {}, generation = 0, saved = 0;
let running = false, failed = false, formChanged = false;
const clone = value => structuredClone(value);
const status = text => { byId('syncStatus').textContent = text; };
function fail(error) {
  console.error(error);
  message(error.message || '요청에 실패했습니다. 잠시 후 다시 시도하세요.');
  status(error.message || '요청에 실패했습니다.');
}
function button(label, action) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.onclick = async () => { b.disabled = true; try { await action(); } catch(e) { fail(e); } finally { b.disabled = false; } };
  return b;
}
async function flush() {
  if (running || failed || generation === saved) return;
  running = true;
  try {
    while (saved < generation) {
      const target = generation, document = clone(payload);
      status('서버에 저장 중… 이 화면을 닫지 마세요.');
      const {data, error} = await client.rpc('cq_save', {owner: account.id, expected_revision: revision, document});
      if (error) throw error;
      revision = Number(data); saved = target;
    }
    status('서버 저장 완료 · 다른 기기에서도 불러올 수 있습니다.');
  } catch(e) {
    failed = true;
    status(String(e.message).includes('SYNC_CONFLICT')
      ? '다른 기기에서 변경되었습니다. 현재 데이터를 백업한 뒤 최신 데이터를 불러오세요.'
      : '서버에 저장하지 못했습니다. 현재 데이터를 백업하고 연결·승인 상태를 확인하세요.');
  } finally { running = false; }
}
const proposalBucket='cq-proposals';
function proposalPath(){if(!account||account.status!=='approved')throw Error('승인된 계정으로 로그인하세요.');return account.id+'/proposal.pdf';}
window.Cloud = {
 async managedProposalAsset(){return this.contractRequest({action:'managedProposal',...window.managedQuoteContext});},
 async renderSharedHistory(root){
  if(!account?.is_admin||!['jswrn7@gmail.com','junsun23@naver.com'].includes(account.email.toLowerCase()))return;
  const group=document.createElement('section');group.className='card admin-shared-history';const heading=document.createElement('h3');heading.textContent='관리자 공유 견적서';const note=document.createElement('p');note.textContent='두 관리자 계정이 작성한 견적서를 함께 확인하고 수정합니다. 원본은 작성 업체에 저장됩니다.';const refresh=button('공유 목록 새로고침',async()=>window.refreshQuoteHistory());const state=document.createElement('p');state.textContent='공유 견적서를 불러오는 중입니다.';group.append(heading,note,refresh,state);root.append(group);
  try{const {data,error}=await client.rpc('cq_shared_admin_quotes');if(error)throw error;if(!group.isConnected)return;state.textContent=data.length?'':'다른 관리자가 저장한 견적서가 없습니다.';
   for(const item of data){const record=item.record,memberSettings=window.BusinessProfile?.shared?window.BusinessProfile.withSettings({company:item.owner_company,...item.settings}):{company:item.owner_company,...item.settings};const card=document.createElement('div');card.className='history-item';const name=document.createElement('strong');name.textContent=(record.data?.client||'이름 없음')+' · '+(record.data?.service||'청소');const meta=document.createElement('small');meta.textContent='작성 업체: '+item.owner_company+' · '+item.owner_email+' · '+(record.data?.date||'');const row=document.createElement('div');row.className='row';
    row.append(button('불러오기 · 수정',async()=>{const fresh=await client.rpc('cq_admin_quote',{target_id:item.owner_id,quote_id:record.id});if(fresh.error)throw fresh.error;window.openAdminQuoteEditor(fresh.data.record,memberSettings,async quoteData=>{const savedQuote=await client.rpc('cq_admin_save_quote',{target_id:item.owner_id,quote_id:record.id,expected_revision:fresh.data.revision,quote_data:quoteData});if(savedQuote.error)throw savedQuote.error;fresh.data.revision=savedQuote.data;window.refreshQuoteHistory();},'history',{ownerId:item.owner_id,quoteId:record.id});}),button('견적서 PDF 보기',async()=>{const file=await window.createMemberQuotePdf(record.data,memberSettings);if(memberPdfUrl)URL.revokeObjectURL(memberPdfUrl);memberPdfUrl=URL.createObjectURL(file);byId('memberPdfTitle').textContent=item.owner_company+' · '+(record.data?.client||'견적서');byId('memberPdfFrame').src=memberPdfUrl;byId('memberPdfDownload').href=memberPdfUrl;byId('memberPdfDownload').download=file.name;byId('memberPdfDialog').showModal();}));card.append(name,meta,row);group.append(card);}
  }catch(e){state.textContent='공유 목록을 불러오지 못했습니다: '+e.message;}
 },
 async contractRequest(body){const {data:{session}}=await client.auth.getSession();if(!session)throw Error('로그인하세요.');const response=await fetch(config.url+'/functions/v1/contracts',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify(body)});if(response.headers.get('Content-Type')?.includes('application/pdf')){if(!response.ok)throw Error('PDF 생성 실패');return response.blob();}const result=await response.json();if(!response.ok)throw Error(response.status===546?'PDF 생성 시간이 초과되었습니다. 저장된 초안은 유지됩니다. 잠시 후 다시 시도해 주세요.':result.error||'계약 요청에 실패했습니다.');return result;},
  async createQuoteLink(file,kind='quote',sourceVersion=null){
    proposalPath();if(file.size>10485760)throw Error('링크로 공유할 PDF는 10MB 이하여야 합니다.');
    const id=crypto.randomUUID(),path=account.id+'/'+id+'.pdf',title=file.name.replace(/\.pdf$/i,'').slice(0,180);
    const bucket=client.storage.from('cq-quote-links');
    const {error:uploadError}=await bucket.upload(path,file,{contentType:'application/pdf',cacheControl:'0'});if(uploadError)throw uploadError;
    const {data,error}=await client.from('cq_quote_links').insert({id,owner_id:account.id,title,path,kind,source_version:sourceVersion,proposal_id:kind==='quote'?(file.proposalId||null):null}).select('id,title,expires_at,path').single();
    if(error){await bucket.remove([path]);throw error;}return data;
  },
  async proposalLink(){if(window.managedQuoteContext)return (await this.managedProposalAsset()).link;
    const info=await this.proposalInfo();if(!info)return null;
    const version=String(info.id||'')+':'+String(info.updated_at||info.created_at||'');
    const {data,error}=await client.from('cq_quote_links').select('id,title,expires_at').eq('kind','proposal').eq('source_version',version).gt('expires_at',new Date(Date.now()+29*86400000).toISOString()).order('created_at',{ascending:false}).limit(1);
    if(error)throw error;if(data.length)return data[0];
    const blob=await this.downloadProposal();return this.createQuoteLink(new File([blob],'회사_제안서.pdf',{type:'application/pdf'}),'proposal',version);
  },
  async quoteLinks(){proposalPath();const {data,error}=await client.from('cq_quote_links').select('id,title,expires_at,path').eq('kind','quote').order('created_at',{ascending:false}).limit(100);if(error)throw error;return data;},
  async removeQuoteLink(link){proposalPath();if(link.path!==account.id+'/'+link.id+'.pdf')throw Error('본인 링크만 중지할 수 있습니다.');const {error}=await client.from('cq_quote_links').delete().eq('id',link.id);if(error)throw error;const {error:fileError}=await client.storage.from('cq-quote-links').remove([link.path]);if(fileError)throw Error('링크는 중지되었습니다. PDF 파일 삭제는 다시 시도하세요.');}
,
  async proposalInfo(){if(window.managedQuoteContext)return (await this.managedProposalAsset()).file;const path=proposalPath();const {data,error}=await client.storage.from(proposalBucket).list(account.id,{limit:10,search:'proposal.pdf'});if(error)throw error;return data.find(f=>f.name==='proposal.pdf')||null;},
  async uploadProposal(file){const path=proposalPath();if(file.size>10485760)throw Error('제안서는 10MB 이하 PDF를 선택하세요.');const header=await file.slice(0,5).text();if(header!=='%PDF-')throw Error('올바른 PDF 파일을 선택하세요.');const {error}=await client.storage.from(proposalBucket).upload(path,file,{upsert:true,contentType:'application/pdf',cacheControl:'0'});if(error)throw error;},
  async downloadProposal(){if(window.managedQuoteContext){const a=await this.managedProposalAsset();if(!a.downloadUrl)throw Error('등록된 제안서가 없습니다.');const r=await fetch(a.downloadUrl,{credentials:'omit'});if(!r.ok)throw Error('제안서를 읽지 못했습니다.');return r.blob();}const {data,error}=await client.storage.from(proposalBucket).download(proposalPath());if(error)throw error;return data;},
  async deleteProposal(){const {error}=await client.storage.from(proposalBucket).remove([proposalPath()]);if(error)throw error;},
  load(key, fallback) {
    if(payload[key]===undefined && key==='cleanquote_offline_settings_v1' && account) return {...clone(fallback),company:account.company};
    return clone(payload[key] ?? fallback);
  },
  persist(key, value) {
    payload[key] = clone(value); generation++;
    if(!failed) status('서버 저장 대기 중…');
    queueMicrotask(flush); return true;
  }
};
window.addEventListener('beforeunload', e => {
  if (generation !== saved || formChanged) { e.preventDefault(); e.returnValue = ''; }
});
byId('reloadCloud').onclick = () => {
  if ((generation !== saved || formChanged) && !confirm('저장되지 않은 변경이 있습니다. 먼저 저장 목록에서 JSON 백업을 받으세요. 그래도 최신 서버 데이터로 새로고침할까요?')) return;
  generation = saved; formChanged = false; location.reload();
};
byId('retryCloud').onclick = () => { failed = false; flush(); };
byId('logoutCloud').onclick = async () => {
  if ((generation !== saved || formChanged) && !confirm('아직 저장되지 않은 변경이 있습니다. 백업하지 않고 로그아웃할까요?')) return;
  generation = saved; formChanged = false;
  const {error} = await client.auth.signOut(); if(error) return fail(error);
  location.reload();
};
let withdrawalBusy=false;
byId('openWithdrawal').onclick = () => {
  byId('withdrawPassword').value='';byId('withdrawConfirmation').value='';
  byId('withdrawMessage').textContent='';byId('withdrawDialog').showModal();
};
byId('cancelWithdrawal').onclick = () => {if(!withdrawalBusy)byId('withdrawDialog').close();};
byId('withdrawDialog').addEventListener('cancel',e=>{if(withdrawalBusy)e.preventDefault();});
byId('withdrawForm').onsubmit = async e => {
  e.preventDefault();if(withdrawalBusy)return;
  if(byId('withdrawConfirmation').value.trim()!=='회원탈퇴') {byId('withdrawMessage').textContent='회원탈퇴 문구를 정확히 입력해 주세요.';return;}
  withdrawalBusy=true;e.submitter.disabled=true;byId('cancelWithdrawal').disabled=true;
  byId('withdrawMessage').textContent='비밀번호를 확인하고 있습니다…';
  try {
    const authResult=await client.auth.signInWithPassword({email:account.email,password:byId('withdrawPassword').value});
    byId('withdrawPassword').value='';if(authResult.error)throw Error('비밀번호를 확인해 주세요.');
    byId('withdrawMessage').textContent='계정과 저장 데이터를 삭제하고 있습니다…';
    await window.Cloud.deleteProposal();
    const {error}=await client.rpc('cq_withdraw',{confirmation:'회원탈퇴'});if(error)throw error;
    generation=saved;formChanged=false;payload={};
    await client.auth.signOut({scope:'local'}).catch(()=>{});
    localStorage.removeItem('cleanquote-auth-v1');
    location.replace(location.origin+location.pathname+'?withdrawn=1');
  } catch(error) {byId('withdrawMessage').textContent=error.message||'탈퇴에 실패했습니다. 다시 시도해 주세요.';}
  finally {withdrawalBusy=false;e.submitter.disabled=false;byId('cancelWithdrawal').disabled=false;}
};
let loginBusy=false;
function loginFeedback(text,kind='info') {
 const el=byId('loginFeedback');el.textContent=text;el.dataset.kind=kind;
 if(text)el.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function loginErrorMessage(error) {
 const code=String(error.code||''),msg=String(error.message||'');
 if(code==='invalid_credentials'||/invalid login credentials/i.test(msg))return '이메일 또는 비밀번호가 일치하지 않습니다. 견적서 사이트 가입 시 정한 비밀번호를 입력하거나 비밀번호를 재설정해 주세요.';
 if(code==='email_not_confirmed'||/email not confirmed/i.test(msg))return '이메일 인증이 필요합니다. 가입 인증 메일을 확인한 뒤 다시 로그인해 주세요.';
 if(/rate|too many/i.test(code+' '+msg))return '로그인 시도가 많습니다. 잠시 기다린 뒤 다시 시도해 주세요.';
 if(/fetch|network|load failed/i.test(msg))return '로그인 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.';
 return '로그인하지 못했습니다. 입력 내용을 확인하고 다시 시도하거나 비밀번호를 재설정해 주세요.';
}
byId('loginForm').addEventListener('invalid',e=>{
 loginFeedback(e.target.id==='loginEmail'?'이메일 주소를 정확히 입력해 주세요.':'비밀번호를 입력해 주세요.','error');
},true);
byId('loginForm').onsubmit = async e => {
  e.preventDefault();if(loginBusy)return;
  const submit=e.submitter;submit.disabled=true;submit.textContent='로그인 중…';loginBusy=true;
  loginFeedback('이메일과 비밀번호를 확인하고 있습니다.');
  try {
    if(!client)throw Error('network not ready');
    const {error} = await client.auth.signInWithPassword({email:byId('loginEmail').value.trim().toLowerCase(),password:byId('loginPassword').value});
    if(error)throw error;loginFeedback('로그인되었습니다. 계정 화면을 불러오고 있습니다.','success');location.reload();
  } catch(error) {loginFeedback(loginErrorMessage(error),'error');}
  finally {submit.disabled=false;submit.textContent='로그인';loginBusy=false;}
};
byId('signupForm').onsubmit = async e => {
  e.preventDefault(); if(!byId('signupConsent').checked) return;
  const submit=e.submitter; submit.disabled=true;submit.textContent='가입 요청 중…';
  const feedback=byId('signupFeedback');feedback.textContent='가입 정보를 확인하고 있습니다.';feedback.dataset.kind='info';
  try {
    const response=await fetch(config.url+'/functions/v1/register-company',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publicKey},body:JSON.stringify({email:byId('signupEmail').value.trim().toLowerCase(),password:byId('signupPassword').value,company:byId('signupCompany').value.trim(),notice_version:noticeVersion,service_consent:true,admin_consent:true})});
    const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'가입을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    byId('signupPassword').value='';feedback.dataset.kind='success';feedback.textContent='가입이 완료되었습니다. 이메일 인증은 필요하지 않습니다. 관리자 승인 후 로그인해 주세요.';
  } catch(error) { feedback.dataset.kind='error';feedback.textContent=/fetch|network/i.test(error.message)?'가입 서버에 연결하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.':error.message; }
  finally {submit.disabled=false;submit.textContent='동의하고 가입 승인 요청';feedback.scrollIntoView({block:'nearest',behavior:'smooth'});}
};
byId('noticeUpdateForm').onsubmit = async e => {
 e.preventDefault(); if(!byId('updatedConsent').checked) return;
 const submit=e.submitter;submit.disabled=true;
 try {const {error}=await client.rpc('cq_accept_notice',{service_consent:true,admin_consent:true});if(error)throw error;location.reload();}
 catch(error){fail(error);}finally{submit.disabled=false;}
};
byId('resetPassword').onclick = async () => {
  const email=byId('loginEmail').value.trim();if(!email||!byId('loginEmail').checkValidity())return loginFeedback('로그인 이메일을 정확히 입력한 뒤 비밀번호 재설정을 눌러주세요.','error');
  const b=byId('resetPassword');b.disabled=true;loginFeedback('비밀번호 재설정 안내를 요청하고 있습니다.');
  try{const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});if(error)throw error;
   loginFeedback('등록된 이메일이면 비밀번호 재설정 안내가 발송됩니다. 받은편지함과 스팸함을 확인해 주세요.','success');
  }catch(error){loginFeedback(loginErrorMessage(error),'error');}finally{b.disabled=false;}
};
byId('newPasswordForm').onsubmit = async e => {
  e.preventDefault(); const {error}=await client.auth.updateUser({password:byId('newPassword').value});
  if(error) return fail(error); location.replace(location.origin+location.pathname);
};
function exportLegacyBackup() {
  try {
    const read=(key,fallback)=>JSON.parse(localStorage.getItem(key)||'null')??fallback;
    const backup={version:1,records:read('cleanquote_offline_records_v1',[]),settings:read('cleanquote_offline_settings_v1',{}),templates:read('cleanquote_offline_templates_v1',{})};
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='견적서_업데이트전_데이터백업.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch(e) {fail(Error('기존 데이터 백업을 읽지 못했습니다. 원래 브라우저에서 다시 확인하세요.'));}
}
byId('legacyBackup').onclick = exportLegacyBackup;
byId('legacyBackupLoggedIn').onclick = exportLegacyBackup;
async function renderAdmin() {
  const root=byId('adminAccounts'); root.replaceChildren();
  const {data,error}=await client.from('cq_accounts').select('id,email,company,status,is_admin,notice_version,notice_accepted_at').order('created_at',{ascending:false});
  if(error) throw error;
  for(const a of data) {
    const row=document.createElement('div'); row.className='card';
    const title=document.createElement('strong'); title.textContent=a.company;
    const meta=document.createElement('p'); meta.textContent=`${a.email} · ${{pending:"승인 대기",approved:"이용 중",suspended:"이용 정지"}[a.status]||a.status} · 안내 확인 ${new Date(a.notice_accepted_at).toLocaleString('ko-KR')}`;
    row.append(title,meta);
    if(!a.is_admin) for(const [label,next] of [['승인','approved'],['이용 정지','suspended']]) {
      row.append(button(label,async()=>{
        const {error}=await client.rpc('cq_admin_status',{target_id:a.id,next_status:next});
        if(error) throw error; await renderAdmin();
      }));
    }
    row.append(button('회원 견적서 보기',async()=>{
      const {data,error}=await client.rpc('cq_admin_document',{target_id:a.id}); if(error) throw error;
      const detail=byId('adminDetail'); detail.replaceChildren();
      const heading=document.createElement('h3'); heading.textContent=a.company+'의 저장된 견적서'; detail.append(heading);
      let memberCompanySettings={company:a.company,...(data.cleanquote_offline_settings_v1||{})};if(window.BusinessProfile?.shared&&a.is_admin&&['jswrn7@gmail.com','junsun23@naver.com'].includes(a.email.toLowerCase()))memberCompanySettings=window.BusinessProfile.withSettings(memberCompanySettings);
      const list=data.cleanquote_offline_records_v1 || [];
      if(!list.length) detail.append(document.createTextNode('저장된 견적서가 없습니다.'));
      const labels={client:'고객명',phone:'연락처',address:'주소',date:'견적일',recipient:'수신 이메일',service:'서비스',frequency:'주기',industry:'업종',serviceDescription:'서비스 설명',scope:'작업 범위',price:'공급가액',priceUnit:'견적 기준',quoteStandardNotice:'개별 공통 안내문',notes:'추가 안내'};
      for(const r of list) {
        const d=document.createElement('details'), summary=document.createElement('summary'); summary.textContent=(r.data?.client||'이름 없음')+' · '+(r.data?.date||''); d.append(summary);
        const dl=document.createElement('dl'); for(const [key,label] of Object.entries(labels)) {
          const dt=document.createElement('dt'),dd=document.createElement('dd'); dt.textContent=label; dd.textContent=(key==='price'||key==='frequency')&&r.data?.quoteMode==='comparison'?'주기별 비교 (PDF의 조건별 내역 참조)':String(r.data?.[key]??''); dl.append(dt,dd);
        } d.append(dl,button('견적서 PDF 보기',async()=>{
          const file=await window.createMemberQuotePdf(r.data,memberCompanySettings);
          if(memberPdfUrl)URL.revokeObjectURL(memberPdfUrl);memberPdfUrl=URL.createObjectURL(file);
          byId('memberPdfTitle').textContent=a.company+' · '+(r.data?.client||'견적서');
          byId('memberPdfFrame').src=memberPdfUrl;
          byId('memberPdfDownload').href=memberPdfUrl;byId('memberPdfDownload').download=file.name;
          byId('memberPdfDialog').showModal();
        }));d.append(button('견적서 수정',async()=>{const fresh=await client.rpc('cq_admin_quote',{target_id:a.id,quote_id:r.id});if(fresh.error)throw fresh.error;window.openAdminQuoteEditor(fresh.data.record,memberCompanySettings,async quoteData=>{const savedQuote=await client.rpc('cq_admin_save_quote',{target_id:a.id,quote_id:r.id,expected_revision:fresh.data.revision,quote_data:quoteData});if(savedQuote.error)throw savedQuote.error;fresh.data.revision=savedQuote.data;try{await renderAdmin();}catch{status('견적 수정은 저장되었습니다. 업체 목록을 새로고침해 주세요.');}byId('adminDetail').replaceChildren();},'adminPanel',{ownerId:a.id,quoteId:r.id});}));detail.append(d);
      }
      const common=data.cleanquote_offline_settings_v1?.standardNotice;
      if(common) {const p=document.createElement('p');p.textContent='업체 공통 안내: '+common;detail.append(p);}
      detail.scrollIntoView({behavior:'smooth'});
    }));
    root.append(row);
  }
}
let memberPdfUrl=null;
byId('closeMemberPdf').onclick=()=>byId('memberPdfDialog').close();
byId('memberPdfDialog').addEventListener('close',()=>{
 byId('memberPdfFrame').removeAttribute('src');byId('memberPdfDownload').removeAttribute('href');
 if(memberPdfUrl)URL.revokeObjectURL(memberPdfUrl);memberPdfUrl=null;
});
byId('refreshAdmin').onclick = () => renderAdmin().catch(fail);
byId('loadAudit').onclick = async () => {
  const {data,error}=await client.rpc('cq_admin_audit'); if(error) return fail(error);
  byId('adminAudit').textContent=data.map(r=>`${new Date(r.created_at).toLocaleString('ko-KR')} · ${r.action} · 관리자 ${r.actor||'탈퇴한 계정'} · 대상 ${r.target||'탈퇴한 계정'}`).join('\n') || '기록이 없습니다.';
};
async function start() {
  if(!config.url || !config.publicKey) {
    message('로그인 서버 연결 준비 중입니다. 기존 서비스의 데이터는 변경되지 않았습니다.');
    document.querySelectorAll('#accountGate button').forEach(b=>b.disabled=true); return;
  }
  const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
  client=createClient(config.url,config.publicKey,{auth:{storageKey:'cleanquote-auth-v1'}});
  byId('loginSubmit').disabled=false;byId('loginSubmit').textContent='로그인';byId('resetPassword').disabled=false;loginFeedback('');
  const recovery=location.hash.includes('type=recovery');
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='PASSWORD_RECOVERY') { byId('newPasswordForm').hidden=false; }
    if(event==='SIGNED_OUT' && account && !withdrawalBusy) { generation=saved;formChanged=false;location.reload(); }
    if(account && session && session.user.id!==account.id) { failed=true;generation=saved;formChanged=false;location.reload(); }
  });
  if(recovery) {byId('newPasswordForm').hidden=false;return;}
  const {data:{user},error}=await client.auth.getUser();
  if(error || !user) {message(new URLSearchParams(location.search).has('withdrawn')?'회원 탈퇴가 완료되었습니다. 계정과 서버에 저장된 설정·견적서를 삭제했습니다.':'로그인하거나 가입 승인을 요청하세요.'); return;}
  const profile=await client.from('cq_accounts').select('*').eq('id',user.id).single();
  if(profile.error) throw profile.error; account=profile.data;
  byId('accountBar').hidden=false; byId('accountName').textContent=account.company+' · '+account.email;
  byId('openWithdrawal').hidden=account.is_admin;
  if(account.notice_version!==noticeVersion) {
    byId('loginForm').hidden=true;byId('signupSection').hidden=true;byId('noticeUpdateForm').hidden=false;
    message('이용 안내가 변경되었습니다. 확인 후 동의하면 계속 이용할 수 있습니다.');return;
  }
  if(account.status!=='approved') {message(account.status==='pending'?'가입 승인 대기 중입니다. 관리자 승인 후 다시 로그인하세요.':'이용이 정지된 계정입니다. 운영자에게 문의하세요.');return;}
  const result=await client.from('cq_documents').select('payload,revision').eq('owner_id',user.id).single();
  if(result.error) throw result.error; payload=result.data.payload;revision=Number(result.data.revision);
  const script=document.createElement('script');script.src='app.js?v=56-progress';
  await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=()=>reject(Error('견적 기능을 불러오지 못했습니다.'));document.body.append(script);});
  const businessScript=document.createElement('script');businessScript.src='business-profile.js?v=54-pdf-folder';await new Promise((resolve,reject)=>{businessScript.onload=resolve;businessScript.onerror=()=>reject(Error('사업자 기본정보 화면을 불러오지 못했습니다.'));document.body.append(businessScript);});await window.BusinessProfile.ready;window.refreshQuoteHistory?.();
  const contractsScript=document.createElement('script');contractsScript.src='contracts-owner.js?v=56-progress';await new Promise((resolve,reject)=>{contractsScript.onload=resolve;contractsScript.onerror=()=>reject(Error('계약 기능을 불러오지 못했습니다.'));document.body.append(contractsScript);});
  byId('accountGate').hidden=true;document.querySelector('main').hidden=false;document.querySelector('[data-tab="history"]').addEventListener('click',()=>window.refreshQuoteHistory());
  byId('cloudControls').hidden=false;status('서버 데이터를 불러왔습니다.');
  document.querySelector('main').addEventListener('input',()=>{formChanged=true;});
  if(account.is_admin) { byId('adminPanel').hidden=false;byId('adminTab').hidden=false;await renderAdmin(); }
  window.linkInquiry164=async(i,k,a)=>{
    if(!i||window.adminQuoteEditing)return
    try{
      if(!/^[a-f0-9-]{36}$/.test(i)||account.id!==(await client.auth.getUser()).data.user?.id)throw Error()
      const {error}=await client.rpc('cq_track164',{i,k,a})
      if(error)throw error
    }catch{status('홈페이지 진행 상태 연동 실패 · 문의함에서 상태를 직접 확인하세요.')}
  }
  await homeBridge();
  setInterval(async()=>{
    if(document.hidden || running || generation!==saved) return;
    const check=await client.from('cq_documents').select('revision').eq('owner_id',user.id).single();
    if(check.error) { status('접근 권한 또는 연결 상태를 확인하세요.');return; }
    if(Number(check.data.revision)!==revision) status('다른 기기에 새 변경이 있습니다. 최신 데이터 불러오기를 눌러주세요.');
  },30000);
}
start().catch(error=>{fail(error);loginFeedback('로그인 서버를 불러오지 못했습니다. 인터넷 연결을 확인하고 페이지를 새로고침해 주세요.','error');});

async function homeBridge(){
 const issue=async kind=>{
 const {data,error}=await client.rpc('cq_bridge_issue',{kind})
 if(error||!data)throw Error('연결 코드를 발급하지 못했습니다. 다시 로그인하세요.')
 return data
 }
 const pass=location.hash.match(/^#inquiry=([a-f0-9]{64})$/)?.[1]
 if(!pass)return
 const msg=document.createElement('p')
 msg.id='inquiryMessage';msg.setAttribute('role','status');msg.style.cssText='padding:14px;background:#eaf3ff;color:#173962;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere'
 byId('editor').prepend(msg)
 msg.textContent='홈페이지 문의를 확인하고 있습니다…'
 try{
 if(typeof window.initIndustry!=='function'||typeof window.templateCategory!=='function')throw Error('견적서 화면을 새로고침해 주세요.')
 const code=await issue('draft')
 const res=await fetch('https://moa-clean-office-71c8b.goldensardine128.chatgpt.site/take-estimate',{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',body:JSON.stringify({pass,code})})
 if(res.status===403)throw Error('홈페이지에 연결된 견적서 계정과 다릅니다. 연결한 계정으로 로그인 후 다시 열어 주세요.')
 if(res.status===410)throw Error('이미 사용했거나 만료된 요청입니다. 홈페이지에서 견적서 작성하기를 다시 눌러 주세요.')
 if(!res.ok)throw Error('문의 연결에 실패했습니다. 홈페이지에서 다시 시도하세요.')
 const {q,member}=await res.json()
 history.replaceState(null,'',location.pathname+location.search)
 if(member!==account.id||(await client.auth.getUser()).data.user?.id!==member)throw Error('로그인 계정이 변경됐습니다. 다시 시도하세요.')
 if(formChanged||['client','phone','address','price'].some(id=>byId(id).value)||window.adminQuoteEditing)throw Error('작성 중인 견적을 보호하기 위해 불러오지 않았습니다. 저장 후 문의를 다시 열어 주세요.')
 for(const [id,key] of [['client','customer'],['phone','phone'],['address','area']])byId(id).value=q[key]||''
 const service=byId('service'),industry=byId('industry'),freq=byId('frequency')
 service.value=window.templateCategory(q.service)
 if(!service.value)service.value='일회성 청소'
 service.dispatchEvent(new Event('change'))
 window.initIndustry(q.service)
 if(industry.value!==q.service){
  industry.value='__custom__'
  industry.dispatchEvent(new Event('change'))
  byId('customIndustry').value=q.service
 }
 if(service.value==='정기청소'){
  freq.add(new Option('주기 협의','주기 협의'))
  freq.value='주기 협의'
  freq.dispatchEvent(new Event('change'))
 }
 for(const [id,key] of [['client','customer'],['phone','phone'],['address','area']])if(byId(id).value!==(q[key]||''))throw Error('문의 입력값을 확인해 주세요.')
 const clear=()=>msg.remove()
 byId('newQuote').addEventListener('click',()=>{if(!byId('client').value)clear()})
 document.addEventListener('click',e=>{if(e.target.closest('button')?.textContent.trim()==='불러오기')clear()})
 formChanged=true
 window.inquiry164=q.inquiryId||null
 msg.textContent='홈페이지 문의 불러오기 완료 · '+q.service+(byId('frequency').value==='주기 협의'?' (작업 주기를 확인하세요)':'')+'\n'+(q.note?'고객 요청  '+q.note+'\n':'')+'현장 주소와 금액을 확인해 주세요. 요청 메모는 견적서에 인쇄되지 않습니다.'
 }catch(e){msg.textContent=e.message||'문의 정보를 가져오지 못했습니다.'}
}
