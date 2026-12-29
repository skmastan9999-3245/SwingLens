import { getChatGPTUser } from '../../chatgpt-auth'
import { handle } from '../../../lib/dhan.mjs'
export async function POST(request: Request){
 return handle(request, Boolean(await getChatGPTUser()))
}
