import {Batch, type Point} from './delhiGeometry';
import type {StreetPoles} from './delhiPoles';

function redFort(b:Batch,x:number,z:number,scale:number){
  const red=0xb45e3f, sandstone=0xcc7652, marble=0xe8d9c2;
  const dome=(dx:number,y:number,r:number)=>{
    // A fluted onion silhouette, drum and needle finial.
    b.spin(dx,y,z,[[r*.81,0],[r*.81,r*.18],[r*.96,r*.33],[r,r*.61],[r*.94,r*.85],
      [r*.76,r*1.07],[r*.42,r*1.23],[r*.13,r*1.44],[0,r*1.67]],marble,20);
    b.spin(dx,y+1.43*r,z,[[r*.11,0],[r*.17,r*.09],[r*.06,r*.17],[0,r*.62]],0xab783c,8);
  };
  b.box(x,5,z,scale*10,13,scale*2.5,red);
  b.box(x,11.43,z,scale*10.3,.65,scale*2.7,marble);
  b.box(x,14,z,scale*2.65,6,scale*1.75,sandstone);
  b.box(x,17.2,z,scale*2.76,.72,scale*1.88,marble);
  dome(x,17.5,scale);
  for(const s of [-1,1]){
    dome(x+s*2.19*scale,11.76,scale*.78);
    const tx=x+s*4*scale;
    b.spin(tx,0,z,[[2.7,0],[1.7,29],[1.7,30]],sandstone);
    for(let y=9;y<=30;y+=7) {
      b.spin(tx,y,z,[[1.85,0],[2.53,.65],[2.53,1],[1.6,1]],marble);
    }
    b.spin(tx,31,z,[[1.58,0],[1.58,2.4],[2.46,2.69]],red);
    dome(tx,33.68,2.24);
  }
}

// Additional roofs and residences fill the horizon outside the driveable map.
export function district(silhouette:Batch,facing:Batch,trees:Batch,rng:()=>number) {
  for(const s of [-1,1]){
    silhouette.box(s*139,-2.35,0,242,4,500,0x8d8271);
    for(let i=-205;i<216;i+=21){
      for(const along of [true,false]){
        const x=along?s*201:i,z=along?i:201*s;
        if(Math.abs(x)<18)continue;
        const h=8+rng()*14;
        silhouette.box(x,h/2,z,21,h,21,0x947051);
        silhouette.box(x,h+.45,z,21.7,.9,21.7,0xbcb09a);
        silhouette.box(x+6,h+1,z-4,6,3.1,5,0xb3957e);
        const edge=s>0?-10.55:10.55;
        const pt=(a:number,y:number):Point=>along?[x+edge,y,z+s*a]:[x-s*a,y,z+edge];
        const u=Math.floor(rng()*4)*.25,v=rng()>.5?.5:0;
        facing.quad(pt(-10.5,0),pt(10.5,0),pt(10.5,h),pt(-10.5,h),0xebe5db,[u+.001,v+.001,u+.249,v+.499]);
        for(let j=0;j<3;j++){
          const a=j*7-7, left=pt(a-5,0),right=pt(a+5,0),top=9+rng()*5;
          if(along){ left[0]-=s*7; right[0]-=s*7; }
          else { left[2]-=s*7; right[2]-=s*7; }
          trees.quad(left,right,[right[0],top,right[2]],[left[0],top,left[2]]);
        }
      }
    }
    redFort(silhouette,s*75,s*223,10);
    redFort(silhouette,-s*39,s*220,8.6);
    for(let i=-222;i<233;i+=17) {
      const height=13+rng()*34;
      silhouette.box(s*233,height/2,i,20,height,16,0x9a9692);
      for(let y=4;y<height-2;y+=4)silhouette.box(s*222.9,y,i,.22,1.8,14,0x53646c);
    }
    // A low stone wall clearly marks the end of each road.
    silhouette.box(s*176.45,.5,0,.85,1.24,352,0xb48263);
    silhouette.box(s*176.45,1.19,0,.98,.16,352,0xe2bc87);
    for(const bank of [-1,1]){
      silhouette.box(bank*97,.5,s*176.45,158,1.24,.85,0xb48263);
      silhouette.box(bank*97,1.19,s*176.45,158,.16,.98,0xe2bc87);
    }
  }
}

function autoRickshaw(street:Batch,x:number,z:number,angle:number,aged:boolean){
  const b = new Batch();
  const green=aged?0x247450:0x087247,yellow=aged?0xd8a349:0xf4b624,black=0x211f1c;
  const chrome=0xa3a7a1,trim=0x35372f,glass=0x34454b;
  // Build in vehicle coordinates (+z forward), then bake the parking angle
  // into the shared static street geometry. No extra draw calls per vehicle.
  type Section = [height:number,halfWidth:number,tail:number,nose:number];
  function shell(rings:Section[],tint:number,power=.45) {
    const edge=([y,rx,rear,front]:Section,k:number):Point=>{
      const a=k*Math.PI/8;
      const curve=(v:number)=>Math.sign(v)*Math.abs(v)**power;
      return [rx*curve(Math.sin(a)),y,(front+rear)/2+(front-rear)/2*curve(Math.cos(a))];
    };
    for(let j=1;j<rings.length;j++){
      const low=rings[j-1],high=rings[j];
      for(let k=0;k<16;k++)b.quad(edge(low,k),edge(low,k+1),edge(high,k+1),edge(high,k),tint);
    }
  }
  function disc(cx:number,cy:number,cz:number,r:number,depth:number,paint:number,axle=false) {
    const first=b.positions.length;
    const rim:[number,number][] = r>.2
      ? [[0,-depth],[r*.87,-depth],[r,-depth*.59],[r,depth*.59],[r*.87,depth],[0,depth]]
      : [[0,-depth],[r,-depth],[r,depth],[0,depth]];
    b.spin(0,0,0,rim,paint,r>.2?14:8);
    for(let i=first;i<b.positions.length;i+=3) {
      const [u,v,w]=[b.positions[i],b.positions[i+1],b.positions[i+2]];
      b.positions[i]=cx+(axle?v:u);
      b.positions[i+1]=cy+(axle?-u:-w);
      b.positions[i+2]=cz+(axle?w:v);
    }
  }

  b.floor(0,.12,0,1.36,2.38,0x453e38);
  b.box(0,.51,0,1.12,.21,2.18,black);
  // Three tyres, inset rims, hubs and front mudguard.
  for(const [u,v] of [[-.62,-.73],[.62,-.73],[0,1.23]]) {
    disc(u,.402,v,.28,.092,black,true);
    disc(u,.402,v,.174,.098,0x6c716f,true);
    disc(u,.402,v,.128,.104,0x393c39,true);
    disc(u,.402,v,.078,.125,chrome,true);
  }
  for(const s of [-1,1]){
    b.box(s*.12,.59,1.23,.035,.43,.048,chrome);
    b.box(s*.64,.52,.23,.16,.081,1.12,black);
    b.box(s*.718,.55,.23,.019,.025,1.13,chrome);
  }
  shell([[.55,.13,1.01,1.5],[.66,.14,1,1.49],[.728,.091,1.08,1.4],[.735,0,1.25,1.25]],green,.8);
  shell([[.51,.53,-1.14,1.02],[.6,.66,-1.19,1.14],[.73,.69,-1.21,1.18],[.77,0,0,0]],green);
  shell([[.74,.67,-1.2,-.48],[1.12,.68,-1.21,-.48],[1.15,0,-.83,-.83]],green);
  shell([[.74,.58,.75,1.16],[.99,.65,.82,1.28],[1.17,.62,.84,1.21]],green,.78);
  shell([[1.13,.63,.83,1.24],[1.175,.63,.82,1.22]],yellow,.78);
  shell([[1.17,.63,.81,1.22],[1.75,.56,.79,1.06]],black,.72);
  shell([[1.2,.626,.815,1.223],[1.69,.56,.802,1.087]],glass,.72);
  // Reflected sky in the windscreen and a single wiper.
  b.quad([-.28,1.49,1.117],[.31,1.49,1.113],[.28,1.68,1.073],[-.28,1.68,1.073],0x647a80);
  b.quad([-.25,1.23,1.211],[-.21,1.23,1.211],[.16,1.43,1.166],[.12,1.43,1.166],black);
  b.box(.16,1.43,1.166,.48,.026,.017,black);
  b.box(0,1.15,.43,.69,.042,.05,trim);
  b.box(0,.95,.54,.055,.39,.055,trim);
  b.box(0,.88,.012,.51,.12,.45,black);
  b.box(0,1.06,-.14,.51,.32,.11,black);
  b.box(0,1.16,-.78,1.16,.13,.52,black);
  b.box(0,1.34,-1,1.13,.38,.16,black);

  // Stitched canvas roof, overhang, rear curtain and passenger window.
  shell([[1.11,.68,-1.2,-.99],[1.71,.68,-1.18,-.98]],yellow);
  b.box(0,1.443,-1.197,.94,.381,.022,trim);
  b.box(0,1.443,-1.213,.891,.34,.017,glass);
  b.box(0,1.566,-1.224,.884,.076,.012,0x65757a);
  shell([[1.7,.695,-1.205,1.076],[1.744,.706,-1.218,1.086]],trim);
  shell([[1.74,.707,-1.22,1.09],[1.843,.69,-1.2,1.06],[1.937,.59,-1.12,.98],
    [1.988,.4,-.97,.86],[2.005,0,-.05,-.05]],yellow);
  b.box(0,.592,-1.21,1.26,.09,.13,black);
  b.box(0,.595,-1.28,1.22,.023,.027,chrome);
  for(let j=0;j<4;j++)b.box(0,.75+j*.058,-1.217,.53,.027,.022,trim);
  for(const s of [-1,1]){
    b.box(s*.665,1.4,-.62,.044,.61,.048,black);
    b.box(s*.642,1.231,-.13,.046,.98,.046,chrome);
    b.box(s*.643,1.064,-.33,.041,.049,.37,black);
    b.box(s*.594,1.431,.86,.057,.574,.062,yellow);
    b.box(s*.67,1.36,.864,.19,.028,.033,black);
    b.box(s*.774,1.419,.864,.024,.13,.026,black);
    disc(s*.774,1.531,.864,.085,.028,trim);
    disc(s*.774,1.531,.86,.071,.029,0x8c9da3);
    disc(s*.381,.958,1.223,.113,.035,black);
    disc(s*.381,.958,1.25,.096,.021,chrome);
    disc(s*.381,.958,1.265,.076,.016,0xffefbd);
    disc(s*.514,1.072,1.139,.048,.018,0xff7d25);
    b.box(s*.483,.878,-1.195,.166,.254,.057,black);
    b.box(s*.483,.923,-1.23,.12,.112,.032,0xbe2a20);
    b.box(s*.483,.824,-1.23,.12,.067,.036,0xec8426);
  }
  for(const [u,y,w] of [[0,.809,1.27],[0,1.046,-1.225]]){
    b.box(u,y,w,.376,.118,.019,0xefbe47);
    for(let i=-3;i<=3;i++) b.box(u+i*.043,y,w+Math.sign(w)*.012,.024,.055,.011,trim);
  }
  const c=Math.cos(angle),s=Math.sin(angle),base=street.positions.length/3;
  for(let i=0;i<b.positions.length;i+=3) {
    const u=b.positions[i],w=b.positions[i+2];
    street.positions.push(x+u*c+w*s,b.positions[i+1],z+w*c-u*s);
  }
  street.uvs.push(...b.uvs);
  street.colors.push(...b.colors);
  for(const index of b.indices)street.indices.push(index+base);
}

export function streetFurniture(props:Batch,poles:StreetPoles) {
  for(const side of [-1,1]){
    for(const [x,z,yaw] of [[-70.95,121,-.107],[-89.07,130.2,3.219],[-38.14,30,.043],[-134.08,68,2.963],
      [-70.93,-67,3.25],[-122,-142,.131],[-38,-77,-.047],[-134,-46,3.018]]) {
      autoRickshaw(props,x*side,z*side,yaw+(side<0?Math.PI:0),yaw>1);
    }
    for(const [x,z,index] of [[-86.8,115,0],[-85,45,1],[-46,7,3],[-34,-99,2],[-133,-44,1]]) {
      poles.sign(x*side,z*side,side,index);
    }
    for(const p of [71.43,37.39,122.71,161.25]){
      poles.powerLine(side*p);
    }
  }
}
