// The owner's numbers of the 13 guns. He tuned them himself (24 December 2026), then played these and kept them (31 December). On 1 January 2027 he asked for faster bullets on all guns and for an Anvil with less recoil that shoots again sooner. They change only with his word.
// The owner-changes files beside this one have the values he set, as he saved them each time.
// Not used by the game: tests/gun-rules.test.mjs compares src/game/weapons/gun-rules.ts with it.
// path: [shots fired, degrees up, degrees right], cumulative, mouse not touched; straight lines between the points.
const FAMILY={close:{speed:610,fall:30,hip:1.8,aimWalk:.9},middle:{speed:860,fall:null,hip:3,aimWalk:.6},far:{speed:1350,fall:null,hip:7,aimWalk:.45}};
const HEAD=2,HEAD_START=5;
const hop=(up,right=0,n=100)=>[[0,0,0],[n,up*n,right*n]];
const GUNS={
 wren:{slot:'sidearm',fam:'close',mode:'semi',dmg:20,far:14,gap:180,mag:15,reload:1300,equip:250,raise:110,back:260,path:hop(.7),hip:0,speed:500,zoom:1.2},
 hornet:{slot:'sidearm',fam:'close',mode:'auto',dmg:9,far:6,gap:56,mag:26,reload:1600,equip:300,raise:110,back:280,hip:0,speed:540,path:[[0,0,0],[20,3.52,.7]],zoom:1.2},
 anvil:{slot:'sidearm',fam:'close',mode:'semi',dmg:55,far:38,gap:330,mag:6,reload:2200,equip:400,raise:150,back:280,hip:0,speed:580,path:hop(1.4),zoom:1.25},
 lancer:{slot:'sidearm',fam:'close',mode:'burst',burst:3,burstGap:60,dmg:17,far:12,gap:225,mag:21,reload:1700,equip:300,raise:120,back:220,hip:0,path:hop(.2,-.06),zoom:1.2},
 viper:{slot:'primary',fam:'close',mode:'auto',dmg:17,far:11,fall:15,gap:60,mag:28,reload:1500,equip:240,raise:100,lower:110,back:300,hopUp:.1,ease:52,hip:0,speed:580,path:[[0,0,0],[1,.0855,0],[2,.3705,0],[4,.9405,-.12],[27,4.9305,-1.5]],zoom:1.25},
 hush:{slot:'primary',fam:'close',mode:'auto',dmg:15,far:10,fall:15,head:1.9,gap:90,mag:30,reload:1700,equip:350,raise:130,back:320,wait:100,hopUp:.1,ease:95,hip:0,speed:440,path:[[0,0,0],[1,.2736,0],[2,.4176,0],[30,4.4496,.8]],zoom:1.3},
 breach:{slot:'primary',fam:'close',mode:'semi',dmg:15,far:5,fall:10,gap:850,mag:5,reload:2260,equip:400,raise:140,back:500,hopUp:.3,ease:20,path:[[0,0,0],[1,4.224,-.264],[2,7.744,-.484]],zoom:1.15,hip:0,speed:470,
  pellets:[[0,0],[0,0.5],[0.43,-0.25],[-0.43,-0.25],[0.94,1.29],[1.52,-0.49],[0,-1.6],[-1.52,-0.49],[-0.94,1.29]]},
 arc:{slot:'primary',fam:'middle',mode:'burst',burst:4,burstGap:70,dmg:18,far:18,gap:180,mag:28,hip:0,speed:1100,reload:2200,equip:400,raise:180,back:320,hopUp:.1,ease:21,path:[[0,0,0],[1,.275,0],[2,.55,.064],[26,5.28,1.6]],zoom:1.35},
 forge:{slot:'primary',fam:'middle',mode:'auto',dmg:30,far:26,fall:40,head:3.5,gap:109,mag:25,hip:0,speed:790,reload:2400,equip:450,raise:270,back:380,hopUp:.2,ease:37,path:[[0,0,0],[1,.1417,-.025],[14,2.7742,-.4893]],zoom:1.5},
 tally:{slot:'primary',fam:'far',mode:'semi',dmg:50,far:50,head:3,gap:375,mag:8,reload:2300,equip:450,raise:230,back:340,wait:50,hopUp:.3,ease:11,path:[[0,0,0],[1,1.638,.26],[2,2.898,.46]],hip:0,speed:1280,zoom:2},
 pike:{slot:'primary',fam:'far',mode:'bolt',dmg:70,far:70,gap:450,mag:5,reload:2300,equip:450,raise:170,back:420,path:hop(1.12),hip:.6,speed:1500,zoom:3},
 kestrel:{slot:'primary',fam:'far',mode:'bolt',dmg:100,far:100,head:3,gap:1500,mag:2,hip:2,speed:1800,reload:3200,equip:650,raise:450,back:700,path:hop(1.2),zoom:8},
 grinder:{slot:'primary',fam:'middle',mode:'auto',dmg:15,far:15,gap:70,mag:60,reload:4000,equip:700,raise:330,back:500,hopUp:.2,ease:18,hip:2,hipEnd:.8,hipShots:15,path:[[0,0,0],[1,.3682,.1117],[11,1.7318,.5253],[22,3.2318,-.3847],[33,4.2318,.0703],[80,5.9318,.0703]],zoom:1.25},
};
if(process.env.PATCH){const p=JSON.parse(process.env.PATCH);for(const k in p)Object.assign(FAMILY[k]??GUNS[k],p[k])} // to try a change without editing: PATCH='{"forge":{"gap":190}}'
for(const [id,g] of Object.entries(GUNS)){const f=FAMILY[g.fam];g.id=id;g.name=id[0].toUpperCase()+id.slice(1);for(const k of ['speed','fall','aimWalk','hip'])g[k]??=f[k]}
const at=(g,n)=>{const p=g.path;for(let i=1;i<p.length;i++)if(n<=p[i][0]||i===p.length-1){const a=p[i-1],b=p[i],t=(n-a[0])/(b[0]-a[0]);return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}};
const kick=(g,n)=>{const a=at(g,n),b=at(g,n+1);return [b[0]-a[0],b[1]-a[1]]};
const dmg=(g,d,z)=>(g.fall&&d>g.fall?g.far:g.dmg)*(z==='head'?g.head??HEAD:1);
const flight=(g,d)=>Math.max(0,d-HEAD_START)/g.speed;
// ms after a shot before the sight starts to come back
const settle=g=>g.mode==='auto'?g.gap+(g.wait??40):g.mode==='burst'?g.burstGap+(g.wait??40):g.wait??50;
const shotTime=(g,n)=>g.mode==='burst'?Math.floor((n-1)/g.burst)*((g.burst-1)*g.burstGap+g.gap)+((n-1)%g.burst)*g.burstGap:(n-1)*g.gap;
const hits=(g,d,z)=>Math.ceil(100/(dmg(g,d,z)*(g.pellets?.length??1)));
module.exports={GUNS,FAMILY,HEAD,HEAD_START,at,kick,dmg,flight,settle,shotTime,hits,IDS:Object.keys(GUNS)};
