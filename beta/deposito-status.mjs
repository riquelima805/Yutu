// Local operator diagnostic. Never signs, writes to SQLite or submits transactions.
import {DatabaseSync} from 'node:sqlite';
import {explorer} from './chain.mjs';
const ref=(process.argv[2]||'').replace(/^#/,'').toLowerCase();
if(!/^[0-9a-f]{8}$/.test(ref))throw Error('Informe os oito últimos caracteres do pedido.');
const db=new DatabaseSync('data/sandbox.sqlite',{readOnly:true});
const rows=db.prepare("select stage,pending is not null as revisao, cursor, payload is not null as atestado,delivery from topups where lower(substr(id,-8))=? limit 2").all(ref);
db.close();
if(rows.length!==1)throw Error('Pedido ausente ou referência ambígua. Confira o número.');
const {delivery,...local}=rows[0];
console.log({pedido:ref,...local,temHash:!!delivery});
if(/^at1[a-z0-9]{58}$/.test(delivery)){
 try{
 const tx=await explorer('/transaction/confirmed/'+delivery);
 const ok=tx?.transaction?.id===delivery&&tx.status==='accepted'&&tx.transaction.execution?.transitions?.some(t=>t.program==='test_usdcx_stablecoin.aleo'&&t.function==='transfer_private');
 console.log(ok?'Transferência privada aceita na Aleo. Verifique o saldo pelo app.':'Sem confirmação de transferência privada. Não repita a operação.');
 }catch{console.log('Consulta à Aleo indisponível. Não repita a operação.');process.exitCode=1;}
}
