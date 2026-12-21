import { translate } from "./i18n.js";

async function sendAuthEmail({email,url,apiKey,from,subject,text},fetchImpl=fetch) {
  const response = await fetchImpl("https://api.resend.com/emails",{
    method:"POST",
    headers:{
      Authorization:`Bearer ${apiKey}`,
      "Content-Type":"application/json"
    },
    body:JSON.stringify({
      from,
      to:[email],
      subject,
      text
    })
  });
  if (!response.ok) throw new Error(`Resend request failed with status ${response.status}`);
}

export function sendPasswordResetEmail({email,url,apiKey,from,lang},fetchImpl) {
  return sendAuthEmail({
    email,url,apiKey,from,
    subject:translate("BANG! BANG! BANG! 密碼重設",lang),
    text:translate("我們收到重設遊戲帳號密碼的要求。\n\n請在 30 分鐘內開啟此連結設定新密碼：\n{url}\n\n若不是你本人要求，請忽略此郵件。",lang,{url})
  },fetchImpl);
}

export function sendVerificationEmail({email,url,apiKey,from,lang},fetchImpl) {
  return sendAuthEmail({
    email,url,apiKey,from,
    subject:translate("確認你的 BANG! BANG! BANG! 帳號",lang),
    text:translate("請在 24 小時內開啟此連結確認 Email 並啟用帳號：\n{url}\n\n若不是你本人建立帳號，請忽略此郵件。",lang,{url})
  },fetchImpl);
}
