import page from "./screen.html?raw"
declare const __SWINGLENS_BUILT_AT__: string
const html = page.replace("__BUILD_ISO__", __SWINGLENS_BUILT_AT__)
export function GET(){
 return new Response(html, {headers:{
  'Content-Type':'text/html; charset=utf-8',
  'X-Content-Type-Options':'nosniff',
  'Cache-Control':'private, no-store',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self'; connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://api-t1.fyers.in https://api.fyers.in wss://socket.fyers.in; object-src 'none'; base-uri 'none'; form-action 'none'"
 }})
}
