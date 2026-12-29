import { getChatGPTUser } from "../../chatgpt-auth";
import { getDb } from "../../../db";
import { watchlists } from "../../../db/schema";
import { eq, and } from "drizzle-orm";

const response = (data: unknown, status=200) =>
  Response.json(data,{status, headers:{"Cache-Control":"private, no-store"}});
export async function POST(request:Request) {
  const owner=(await getChatGPTUser())?.userId;
  if(!owner) return response({},401);
  if(request.headers.get("origin")!==new URL(request.url).origin || request.headers.get("x-swinglens")!=="1" || request.headers.get("sec-fetch-site")==="cross-site" ||
    !request.headers.get("content-type")?.startsWith("application/json")) return response({},403);
  const body=await request.json().catch(()=>null) as {revision?:number,symbols?:unknown[],action?:string}|null;
  if(!body) return response({},400);
  const db=getDb();
  if(body.action==="load"){
    const [row]=await db.select().from(watchlists).where(eq(watchlists.owner,owner));
    return response({revision:row?.revision??0,symbols:row?JSON.parse(row.symbols):[]});
  }
  const {revision,symbols}=body;
  if(body.action!=="save" || typeof revision!=="number" || !Number.isSafeInteger(revision) || revision<0 ||
    !Array.isArray(symbols) || symbols.length>5000 || new Set(symbols).size!==symbols.length ||
    !symbols.every(s=>typeof s==="string" && /^[A-Z0-9&_.-]{1,35}$/.test(s))) return response({},400);
  const values={symbols:JSON.stringify(symbols),revision:revision+1};
  const wrote = revision===0 ?
    await db.insert(watchlists).values({owner,...values}).onConflictDoNothing().returning({revision:watchlists.revision}) :
    await db.update(watchlists).set(values).where(and(eq(watchlists.owner,owner),eq(watchlists.revision,revision))).returning({revision:watchlists.revision});
  return wrote.length ? response(wrote[0]) : response({},409);
}
