import { getChatGPTUser } from '../../chatgpt-auth'
import { fyers } from '../../../lib/fyers.mjs'
export async function POST(request:Request){
 return fyers(request, (await getChatGPTUser())?.userId)
}
