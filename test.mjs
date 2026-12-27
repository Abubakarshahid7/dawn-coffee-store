import assert from 'node:assert/strict'
import test from 'node:test'
process.env.PORT='0'
process.env.DB_FILE=':memory:'
const {server}=await import('./server.mjs')
const url='http://127.0.0.1:'+server.address().port
async function request(body,status=200){
  const response=await fetch(url+'/api',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  assert.equal(response.status,status)
  return response.json()
}
test('Local API and database',async t=>{
  t.after(()=>server.close())
  const page=await (await fetch(url)).text()
  new Function(page.split('<script>')[1].split('</script>')[0])
  await request({},400)
  const customer='Test'
  await request({customer,cart:[1,99,0]},409)
  const before=await request()
  assert.equal(before.products[0].stock,32)
  assert.equal(before.orders.length,0)
  const first=await request({customer,cart:[1,0,0],total:1})
  assert.equal(first.orders[0].total,2100)
  const second=await request({customer,cart:[1,1,0]})
  assert.equal(second.orders[0].total,4250)
  assert.equal(second.products[0].stock,30)
})
