// The owner's numbers of the 13 guns, which he tuned himself (23 December 2026). They change only with his word.
// owner-changes.json beside this file has the 64 values he set, as he saved them.
// Not used by the game: tests/gun-rules.test.mjs compares src/game/weapons/gun-rules.ts with it.
// path: [shots fired, degrees up, degrees right], cumulative, mouse not touched; straight lines between the points.
const FAMILY={close:{speed:340,fall:30,hip:1.8,aimWalk:.75},middle:{speed:480,fall:null,hip:3,aimWalk:.6},far:{speed:800,fall:null,hip:7,aimWalk:.45}};
const HEAD=2,HEAD_START=5;
const hop=(up,right=0,n=100)=>[[0,0,0],[n,up*n,right*n]];
const GUNS={
 wren:{slot:'sidearm',fam:'close',mode:'semi',dmg:20,far:14,gap:180,mag:12,reload:1300,equip:250,raise:110,back:260,ownReturn:1,path:hop(.7),hip:.1,zoom:1.2},
 hornet:{slot:'sidearm',fam:'close',mode:'auto',dmg:7,far:5,gap:56,mag:20,reload:1600,equip:300,raise:110,back:280,hip:.6,path:[[0,0,0],[20,3.52,.7]],zoom:1.2},
 anvil:{slot:'sidearm',fam:'close',mode:'semi',dmg:55,far:38,gap:399,mag:6,reload:2200,equip:400,raise:150,back:420,path:hop(1.8),zoom:1.25},
 lancer:{slot:'sidearm',fam:'close',mode:'burst',burst:3,burstGap:60,dmg:17,far:12,gap:225,mag:18,reload:1700,equip:300,raise:120,back:220,ownReturn:1,path:hop(.2,-.06),zoom:1.2},
 viper:{slot:'primary',fam:'close',mode:'auto',dmg:14,far:5,fall:10,gap:40,mag:20,reload:1700,equip:290,raise:120,lower:120,back:300,ownReturn:1,hopUp:.3,ease:22,hip:1.1,path:[[0,0,0],[1,.396,0],[4,1.476,0],[27,6.516,-3.3]],zoom:1.25},
 hush:{slot:'primary',fam:'close',mode:'auto',dmg:13,far:9,fall:22,gap:80,mag:30,reload:2000,equip:350,raise:130,back:260,ownReturn:1,ease:104,hip:.7,path:[[0,0,0],[1,.198,0],[4,.594,0],[30,4.026,.2]],zoom:1.3},
 breach:{slot:'primary',fam:'close',mode:'semi',dmg:15,far:5,fall:10,gap:850,mag:5,reload:2260,equip:400,raise:140,back:500,ownReturn:1,hopUp:.3,ease:20,path:[[0,0,0],[1,4.224,-.264],[2,7.744,-.484]],zoom:1.15,hip:0,
  pellets:[[0,0],[0,0.5],[0.43,-0.25],[-0.43,-0.25],[0.94,1.29],[1.52,-0.49],[0,-1.6],[-1.52,-0.49],[-0.94,1.29]]},
 arc:{slot:'primary',fam:'middle',mode:'burst',burst:4,burstGap:70,dmg:17,far:17,gap:180,mag:26,reload:2200,equip:400,raise:180,back:320,ownReturn:1,hopUp:.1,ease:21,path:[[0,0,0],[1,.4,0],[2,.8,.096],[26,7.68,2.4]],zoom:1.35},
 forge:{slot:'primary',fam:'middle',mode:'auto',dmg:30,far:30,head:2.1,gap:102,mag:25,reload:2400,equip:450,raise:270,back:380,ownReturn:1,hopUp:.3,ease:37,path:[[0,0,0],[1,.126,-.015],[14,2.466,-.2936]],zoom:1.5},
 tally:{slot:'primary',fam:'far',mode:'semi',dmg:36,far:36,gap:240,mag:15,reload:2300,equip:450,raise:230,back:300,ownReturn:1,path:hop(.9),hip:.5,hipEnd:.49,hipShots:15,zoom:2},
 pike:{slot:'primary',fam:'far',mode:'bolt',dmg:70,far:70,gap:650,mag:6,reload:2300,equip:450,raise:170,back:420,path:hop(1.6),hip:2.6,zoom:3},
 kestrel:{slot:'primary',fam:'far',mode:'bolt',dmg:110,far:110,gap:1500,mag:5,reload:3200,equip:650,raise:450,back:700,path:hop(1.2),zoom:8},
 grinder:{slot:'primary',fam:'middle',mode:'auto',dmg:15,far:15,gap:70,mag:80,reload:4000,equip:700,raise:330,back:500,hip:4.5,hipEnd:1.5,hipShots:15,path:[[0,0,0],[5,1.5,.7],[10,3,-.7],[15,4,0],[80,5.7,0]],zoom:1.25},
};
if(process.env.PATCH){const p=JSON.parse(process.env.PATCH);for(const k in p)Object.assign(FAMILY[k]??GUNS[k],p[k])} // to try a change without editing: PATCH='{"forge":{"gap":190}}'
for(const [id,g] of Object.entries(GUNS)){const f=FAMILY[g.fam];g.id=id;g.name=id[0].toUpperCase()+id.slice(1);for(const k of ['speed','fall','aimWalk','hip'])g[k]??=f[k]}
const at=(g,n)=>{const p=g.path;for(let i=1;i<p.length;i++)if(n<=p[i][0]||i===p.length-1){const a=p[i-1],b=p[i],t=(n-a[0])/(b[0]-a[0]);return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}};
const kick=(g,n)=>{const a=at(g,n),b=at(g,n+1);return [b[0]-a[0],b[1]-a[1]]};
const dmg=(g,d,z)=>(g.fall&&d>g.fall?g.far:g.dmg)*(z==='head'?g.head??HEAD:1);
const flight=(g,d)=>Math.max(0,d-HEAD_START)/g.speed;
// ms after a shot before the sight starts to come back
const settle=g=>g.settle??(g.mode==='auto'?g.gap+40:g.mode==='burst'?g.burstGap+40:50);
const shotTime=(g,n)=>g.mode==='burst'?Math.floor((n-1)/g.burst)*((g.burst-1)*g.burstGap+g.gap)+((n-1)%g.burst)*g.burstGap:(n-1)*g.gap;
const hits=(g,d,z)=>Math.ceil(100/(dmg(g,d,z)*(g.pellets?.length??1)));
module.exports={GUNS,FAMILY,HEAD,HEAD_START,at,kick,dmg,flight,settle,shotTime,hits,IDS:Object.keys(GUNS)};
