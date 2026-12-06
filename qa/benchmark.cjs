// Run against an ephemeral database only. Optional module root permits a fair source comparison.
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const root = path.resolve(process.env.BENCH_BACKEND || path.join(__dirname,'../ai-resume-backend'));
const load = createRequire(path.join(root,'package.json'));
const mongoose = load('mongoose');
async function main() {
  process.env.NODE_ENV='test';process.env.JWT_SECRET=randomUUID();process.env.GEMINI_API_KEY='fixture';
  const db=await load('mongodb-memory-server').MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(db.getUri());
    const user=await load('./models/User').create({name:'Candidate',email:'bench@example.invalid',password:randomUUID(),isVerified:true});
    const model=load('./models/ArenaHistory');
    await model.insertMany(Array.from({length:250},(_,i)=>({userId:user._id,feature:'ats_analysis',selectedModel:'auto',compareMode:false,
      input:{},results:[{model:'fixture',output:{suggestions:['x'.repeat(2000)]},scores:{ats:50+i%50}}]})));
    const token=load('jsonwebtoken').sign({userId:user.id,purpose:'access',tokenVersion:0},process.env.JWT_SECRET,{expiresIn:'5m'});
    server=load('./app').listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
    const url='http://127.0.0.1:'+server.address().port+'/api/analysis/dashboard/stats';
    const read=async()=>{const t=performance.now();const r=await fetch(url,{headers:{Authorization:'Bearer '+token}});
      const data=await r.json();if(!r.ok || !data.success)throw new Error('unexpected benchmark response');return performance.now()-t;};
    for(let i=0;i<5;i++) await read();
    const rssStart=process.memoryUsage().rss, t=performance.now(), samples=[];
    for(let i=0;i<20;i++) samples.push(...await Promise.all(Array.from({length:5},read)));
    const duration=performance.now()-t;samples.sort((a,b)=>a-b);
    console.log(JSON.stringify({samples:100,concurrency:5,rows:250,errors:0,p50:samples[49],p95:samples[94],p99:samples[98],
      requestsPerSecond:100000/duration,rssStart,rssEnd:process.memoryUsage().rss}));
  } finally {
    if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
    await mongoose.disconnect();await db.stop();
  }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
