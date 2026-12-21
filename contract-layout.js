'use strict';
(()=>{
 const clean=value=>String(value??'').replace(/\r\n?/g,'\n');
 const money=value=>Math.round(Number(value)||0).toLocaleString('ko-KR')+'원';
 function terms(d){
  let value=clean(d.termsTemplate||d.terms);
  if(!value.includes('[청소범위]')&&!value.includes(clean(d.scope).trim())&&/①\s*본 계약의 청소관리 구역/.test(value))value=value.replace(/(①\s*본 계약의 청소관리 구역[^\n]*)(?:\n[ \t]*)?/, '$1\n[청소범위]\n');
  if(!value.includes('[작업시간]')&&/청소관리 작업시간\s*\n\s*∙[ \t]*(?:\n|$)/.test(value))value=value.replace(/(청소관리 작업시간\s*\n\s*∙)[ \t]*/, '$1 [작업시간]');
  const values={'계약시작일':d.startDate,'계약종료일':d.endDate,'대금기준':d.priceUnit,'총계약금액':money(Number(d.amount)+Math.round(Number(d.amount)*.1)),'납부일':d.paymentDay,'청소범위':d.scope,'작업시간':d.workTime||'별도 협의','작업주기':d.frequency||'별도 협의','작업요일':d.workDays||'별도 협의'};
  return value.replace(/\[([^\]]+)\]/g,(token,key)=>Object.hasOwn(values,key)?clean(values[key]):token);
 }
 function rows(d){
  const party=(company,address,number,representative,phone)=>['상호 : '+(company||''),'주소 : '+(address||''),'사업자등록번호 : '+(number||''),'대표자 : '+(representative||''),...(phone?['연락처 : '+phone]:[])].join('\n');
  return [
   ['계약자','발주자(갑)',party(d.clientName,d.address,d.clientBusinessNumber,d.clientRepresentative,'')],
   ['계약자','수급자(을)',party(d.supplierCompany,d.supplierAddress,d.supplierBusinessNumber,d.supplierRepresentative,d.supplierPhone)],
   ['계약내용','계약명',[d.service,d.industry].filter(Boolean).join(' · ')],
   ['계약내용','계약금액\n('+d.priceUnit+')','공급가액 '+money(d.amount)+' / 부가세 '+money(Math.round(Number(d.amount)*.1))+'\n총합계 : '+money(Number(d.amount)+Math.round(Number(d.amount)*.1))],
   ['계약내용','입금계좌',d.bankAccount||''],
   ['계약내용','계약기간',(d.startDate||'')+' ~ '+(d.endDate||'')],
   ['계약내용','작업일정',[d.frequency,d.workDays,d.holidayRest?'공휴일 휴무':''].filter(Boolean).join(' · ')],
   ['계약내용','작업시간',d.workTime||'별도 협의'],
   ['계약내용','기타사항','계약금액은 매월 '+(d.paymentDay||'  ')+'일 '+(d.paymentTerms||'')+'로 지정한 계좌로 입금하기로 한다.'+(d.specialTerms?'\n'+(d.specialTerms.length>240?'별첨 기타사항 참조':d.specialTerms):'')]
  ];
 }
 const affirmation='발주자와 수급자는 위와 같이 계약을 체결하고 신의와 성실로 계약상의 의무를 이행 할 것을 확약하며, 이에 이 계약의 증거로서 계약서를 작성하여 기명날인한 후 각각 1통씩 보관한다.';
 const date=value=>value?new Date(value).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}):'년       월       일';
 function missingArticles(d){
  const value=clean(d.termsTemplate||d.terms);
  if(!value.includes('“갑”이 관리하는 단지 청소용역 업무')||!value.includes('“을”이 수행함에 있어'))return [];
  return Array.from({length:17},(_,i)=>i+1).filter(i=>!new RegExp('제\\s*'+i+'\\s*조').test(value));
 }
 function assertComplete(d){if(missingArticles(d).length)throw Error('원본 기본폼에 누락된 조항이 있습니다. ‘원본 기본폼 1~17조 불러오기’를 누른 뒤 저장하세요.');}
 function isCorporate(d){return d?.clientEntityType==='corporate'||/(?:주식회사|유한회사|유한책임회사|사단법인|재단법인|법인|㈜|\(\s*주\s*\)|（주）)/.test(String(d?.clientName||''));}
 globalThis.ContractLayout={terms,rows,affirmation,date,missingArticles,assertComplete,isCorporate};
})();
