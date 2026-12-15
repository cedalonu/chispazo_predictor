// Genera y congela las predicciones Gemini de Chispazo en CI.
// Walk-forward estricto: para el objetivo N solo se entrena con sorteos < N.
// Replica src/geminiWorker.ts (112 features, 28 clasificadores RF, seed 42).
import fs from 'node:fs';
import { RandomForestClassifier } from 'ml-random-forest';
const CSV='data.csv', OUT='public/data/gemini-dynamic.json', WINDOWS=[5,10,20], ESTIMATORS=100;
function parseCsv(raw){
 const lines=raw.trim().split(/\r?\n/),draws=[];
 for(let i=1;i<lines.length;i++){const c=lines[i].split(',');if(c.length<8)continue;
  const num=Number.parseInt(c[0],10),win=[2,3,4,5,6].map(k=>Number.parseInt(c[k],10));
  if(Number.isFinite(num)&&win.every(n=>Number.isInteger(n)&&n>=1&&n<=28))draws.push({num,win});
 }return draws.sort((a,b)=>a.num-b.num);
}
function buildMatrices(wins){
 const N=wins.length,y=wins.map(w=>{const r=new Array(28).fill(0);w.forEach(n=>{if(n>=1&&n<=28)r[n-1]=1;});return r;}),X=[];
 for(let t=0;t<N;t++){if(t<25){X.push(new Array(112).fill(0));continue;}const f=[];
  for(let n=0;n<28;n++){let last=-1;for(let i=t-1;i>=0;i--)if(y[i][n]===1){last=i;break;}f.push(last>=0?t-1-last:t);}
  for(const w of WINDOWS)for(let n=0;n<28;n++){let s=0;for(let i=t-w;i<t;i++)s+=y[i][n];f.push(s/w);}X.push(f);
 }return {X,y};
}
function futureFeatures(y){const N=y.length,f=[];
 for(let n=0;n<28;n++){let last=-1;for(let i=N-1;i>=0;i--)if(y[i][n]===1){last=i;break;}f.push(last>=0?N-1-last:N);}
 for(const w of WINDOWS)for(let n=0;n<28;n++){let s=0;for(let i=N-w;i<N;i++)s+=y[i][n];f.push(s/w);}return f;
}
function rank(wins){const {X,y}=buildMatrices(wins),xf=futureFeatures(y),N=y.length,start=Math.max(25,N-300),Xt=X.slice(start,N),probs=[];
 for(let b=0;b<28;b++){const yt=Xt.map((_,i)=>y[start+i][b]);const clf=new RandomForestClassifier({nEstimators:ESTIMATORS,maxFeatures:10,replacement:true,useSampleBagging:true,seed:42,noOOB:true,treeOptions:{maxDepth:5}});clf.train(Xt,yt);const p=clf.predictProbability([xf],1);probs.push(Array.isArray(p)?p[0]:p);}
 return probs.map((prob,i)=>({num:i+1,prob})).sort((a,b)=>b.prob-a.prob).map(x=>x.num);
}
function pm1(g){return [...new Set(g.flatMap(n=>[n-1,n,n+1].filter(x=>x>=1&&x<=28)))].sort((a,b)=>a-b);}
const draws=parseCsv(fs.readFileSync(CSV,'utf8'));if(draws.length<1000)throw new Error('CSV incompleto o inválido');
const last=draws.at(-1).num;fs.mkdirSync('public/data',{recursive:true});let prior={};
if(fs.existsSync(OUT)){try{prior=JSON.parse(fs.readFileSync(OUT,'utf8')).groups||{};}catch{}}
const targets=[...draws.slice(-30).map(d=>d.num),last+1];let created=0;
for(const target of targets){if(Array.isArray(prior[String(target)])&&prior[String(target)].length===8)continue;
 const history=draws.filter(d=>d.num<target);if(history.length<40)continue;
 const nums=rank(history.map(d=>d.win)),base=[5,10,14,22].map(k=>nums.slice(0,k).sort((a,b)=>a-b));
 prior[String(target)]=[...base,...base.map(pm1)];created++;console.log('Gemini #'+target+' generado con '+history.length+' sorteos previos');
}
const groups=Object.fromEntries(Object.entries(prior).sort((a,b)=>Number(a[0])-Number(b[0])));
fs.writeFileSync(OUT,JSON.stringify({version:1,sourceLastDraw:last,generatedAt:new Date().toISOString(),groups}));
console.log('Snapshot Gemini listo: '+created+' nuevos; '+Object.keys(groups).length+' objetivos; último #'+last);
