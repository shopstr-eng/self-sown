/** @jest-environment node */
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools";
import { createHash, randomUUID } from "node:crypto";
import handler from "@/pages/api/privacy/deletion";
import { processDeletionOperation } from "@/utils/privacy/deletion";

jest.mock("@/utils/db/db-service", () => ({
  ensureTablesInitialized: jest.fn(), getDbPool: jest.fn(() => ({})),
}));
jest.mock("@/utils/rate-limit", () => ({ applyRateLimit: jest.fn(async () => true) }));
jest.mock("@/utils/privacy/deletion", () => {
  class DeletionError extends Error { status = 400; }
  return { DeletionError, processDeletionOperation: jest.fn(async () => ({ status: "prepared" })) };
});
const key=generateSecretKey();
const owner=getPublicKey(key);
const url="https://example.invalid/api/privacy/deletion";
const body=()=>({operation:"prepare",requestId:randomUUID(),mode:"account",categories:[],relays:[]});
function auth(payload: unknown, withPayload=true) {
  const tags=[["u",url],["method","POST"]];
  if(withPayload)tags.push(["payload",createHash("sha256").update(JSON.stringify(payload)).digest("hex")]);
  return "Nostr "+Buffer.from(JSON.stringify(finalizeEvent({kind:27235,created_at:Math.floor(Date.now()/1000),content:"",tags},key))).toString("base64");
}
async function call(payload: unknown, authorization?: string) {
  const req:any={method:"POST",url:"/api/privacy/deletion",headers:{host:"example.invalid","x-forwarded-proto":"https",authorization},body:payload};
  const res:any={setHeader:jest.fn(),status:jest.fn().mockReturnThis(),json:jest.fn().mockReturnThis()};
  await handler(req,res);
  return res;
}
beforeEach(()=>jest.clearAllMocks());
it("requires a real user signature, not caller-supplied email or pubkey",async()=>{
  const res=await call({...body(),pubkey:owner,email:"someone@example.invalid"});
  expect(res.status).toHaveBeenCalledWith(401);
  expect(processDeletionOperation).not.toHaveBeenCalled();
});
it("binds all deletion choices to the signature and derives the actual owner",async()=>{
  const payload={...body(),pubkey:"f".repeat(64)};
  await call(payload,auth(payload));
  expect(processDeletionOperation).toHaveBeenCalledWith(expect.anything(),owner,payload);
  jest.clearAllMocks();
  const changed={...payload,mode:"data",categories:["content"]};
  const res=await call(changed,auth(payload));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(processDeletionOperation).not.toHaveBeenCalled();
});
it("rejects payload-less proofs for irreversible operations",async()=>{
  const payload=body();
  const res=await call(payload,auth(payload,false));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(processDeletionOperation).not.toHaveBeenCalled();
});
