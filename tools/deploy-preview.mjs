import {readFileSync} from "node:fs";
import {setTimeout as wait} from "node:timers/promises";

const {YC_SERVICE_ACCOUNT_ID, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN, GITHUB_SHA}=process.env;
const functionId="d4e00rsc21jvjpd4avcf";
const content=readFileSync(".build/endlessbrot-preview.zip").toString("base64");

async function request(url,options) {
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw Error(new URL(url).host+" responded "+response.status);
  return response.json();
}
const url=new URL(ACTIONS_ID_TOKEN_REQUEST_URL);
url.searchParams.set("audience","https://github.com/sqarrt/endlessbrot");
const {value}=await request(url,{headers:{Authorization:"Bearer "+ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
if(!value || !YC_SERVICE_ACCOUNT_ID) throw Error("Missing deployment identity");
const {access_token}=await request("https://auth.yandex.cloud/oauth/token",{
  method:"POST",
  body:new URLSearchParams({
    grant_type:"urn:ietf:params:oauth:grant-type:token-exchange",
    requested_token_type:"urn:ietf:params:oauth:token-type:access_token",
    audience:YC_SERVICE_ACCOUNT_ID,
    subject_token:value,
    subject_token_type:"urn:ietf:params:oauth:token-type:id_token"
  })
});
if(!access_token) throw Error("Yandex token exchange failed");
console.log("::add-mask::"+access_token);
const headers={Authorization:"Bearer "+access_token,"Content-Type":"application/json"};
let op=await request("https://serverless-functions.api.cloud.yandex.net/functions/v1/versions",{
  method:"POST",headers,
  body:JSON.stringify({functionId,description:"GitHub "+GITHUB_SHA,runtime:"nodejs22",
    entrypoint:"index.handler",resources:{memory:"1073741824"},executionTimeout:"30s",content})
});
for(let i=0;!op.done && i<100;i++){
  await wait(3000);
  op=await request("https://operation.api.cloud.yandex.net/operations/"+op.id,{headers});
}
if(!op.done || op.error) throw Error("Function deployment failed: "+(op.error?.message || op.id));
console.log("Published",op.response?.id,GITHUB_SHA);
