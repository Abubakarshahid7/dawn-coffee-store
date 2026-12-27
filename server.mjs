import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'

const port = Number(process.env.PORT ?? 4312)
const db = new DatabaseSync(process.env.DB_FILE || new URL('./data.sqlite',import.meta.url))
const page = readFileSync(new URL('./index.html',import.meta.url))
const query = sql => db.prepare(sql)
function check(value,message='Invalid request',status=400){
  if(!value) throw Object.assign(new Error(message),{status})
}
function label(value){
  check(typeof value==='string' && value.trim().length && value.length<=60,'Enter a name up to 60 characters.')
  return value.trim()
}
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;')
db.exec(`
  CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT,price INTEGER,stock INTEGER CHECK(stock>=0));
  INSERT OR IGNORE INTO products VALUES(1,'House blend',1850,32),(2,'Highland',2400,18),(3,'Night roast',2100,24);
  CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,customer TEXT,total INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS items(order_id INTEGER REFERENCES orders(id),product INTEGER REFERENCES products(id),
    units INTEGER,price INTEGER,PRIMARY KEY(order_id,product));
`)
function snapshot(){
  return {
    products:query('SELECT * FROM products ORDER BY id').all(),
    orders:query(`SELECT o.*,group_concat(p.name || ' × ' || i.units, ', ') AS summary FROM orders o
      JOIN items i ON i.order_id=o.id JOIN products p ON p.id=i.product GROUP BY o.id ORDER BY o.id DESC LIMIT 20`).all()
  }
}
function change({customer,cart}){
  check(Array.isArray(cart) && cart.length===3 && cart.some(Boolean),'Choose a product.')
  const order=query('INSERT INTO orders(customer,total) VALUES(?,0)').run(label(customer)).lastInsertRowid
  let sum=0
  cart.forEach((units,index)=>{
    check(Number.isInteger(units) && units>=0 && units<=100)
    if(!units) return
    const id=index+1
    check(query('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?').run(units,id,units).changes,'Insufficient stock. Refresh your bag.',409)
    const {price}=query('SELECT price FROM products WHERE id=?').get(id)
    query('INSERT INTO items VALUES(?,?,?,?)').run(order,id,units,price)
    sum+=price*units
  })
  query('UPDATE orders SET total=? WHERE id=?').run(sum+(sum<4000?250:0),order)
}

export const server = createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('X-Content-Type-Options','nosniff')
  try {
    const host='127.0.0.1:'+server.address().port
    check(req.headers.host===host, 'Use the printed local URL.',403)
    if(req.url==='/' && req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end(page)
    }
    res.setHeader('Content-Type','application/json')
    check(req.url==='/api','Unknown route',404)
    if(req.method==='POST'){
      check(!req.headers.origin || req.headers.origin==='http://'+host,'Invalid origin',403)
      check(req.headers['content-type']==='application/json','Expected JSON',415)
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){
        raw+=chunk
        check(raw.length<=8192,'Request too large',413)
      }
      let body
      try { body=JSON.parse(raw) } catch { check(false) }
      check(body && typeof body==='object')
      db.exec('BEGIN IMMEDIATE')
      try {
        change(body)
        db.exec('COMMIT')
      } catch(error){
        db.exec('ROLLBACK')
        throw error
      }
    } else check(req.method==='GET','Unsupported method',405)
    res.end(JSON.stringify(snapshot()))
  } catch(error){
    res.statusCode=error.status || 500
    res.end(JSON.stringify({error:error.status?error.message:'Database unavailable'}))
  }
})
server.listen(port,'127.0.0.1')
await once(server,'listening')
console.log('http://127.0.0.1:'+server.address().port)
server.on('close',()=>db.close())
