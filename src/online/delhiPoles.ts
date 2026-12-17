import * as THREE from 'three';
import {Batch, type Point} from './delhiGeometry';
import type {OnlineSnapshot,Point3} from './protocol';

type Pole = {
  x:number; z:number; height:number; age:number; direction:number;
  start:number; end:number; sign:number;
};

// Keep the existing shared geometry: only transform vertices of struck props.
// Every swing is computed from the original coordinates, including the cables.
export class StreetPoles {
  constructor(private readonly reserved?: (x:number,z:number)=>boolean) {}
  private posts=new Batch();
  private signs=new Batch();
  private wires=new Batch();
  private poles:Pole[]=[];
  private spans:{a:Pole;b:Pole;start:number;end:number}[]=[];
  private bodies!:THREE.BufferAttribute;
  private panels!:THREE.BufferAttribute;
  private lines!:THREE.BufferAttribute;
  private add(x:number,z:number,height:number,start:number,sign=-1) {
    const pole={x,z,height,start,end:this.posts.positions.length,sign,age:-1,direction:1};
    this.poles.push(pole);
    return pole;
  }
  lamp(x:number,z:number,side:number){
    if(this.reserved?.(x,z))return;
    const p=this.posts,start=p.positions.length;
    p.box(x,3.51,z,.105,7,.105,0x494844);
    p.box(x,.69,z,.24,1.39,.24,0x353838);
    p.box(x+side*.75,6.98,z,1.62,.076,.093,0x514d48);
    p.box(x+side*1.55,6.93,z,.8,.17,.36,0x43454a);
    p.floor(x+side*1.55,6.83,z,-.73,.3,0xffe4bc);
    this.add(x,z,7,start);
  }
  sign(x:number,z:number,side:number,index:number){
    if(this.reserved?.(x,z))return;
    const p=this.posts,start=p.positions.length,v=(3-index)*.25;
    p.box(x,2.43,z,.127,4.86,.127,0x655c4c);
    p.box(x,4.29,z,3.3,1.65,.115,0x565c50);
    this.add(x,z,5.1,start,this.signs.positions.length);
    this.signs.quad([x-side*1.64,3.49,z+side*.061],[x+side*1.64,3.49,z+side*.061],
      [x+side*1.64,5.09,z+side*.061],[x-side*1.64,5.09,z+side*.061],0xffffff,[0,v,1,v+.25]);
  }
  powerLine(x:number){
    const p=this.posts,h=8;
    let previous:Pole|undefined;
    for(let z=-148;z<=148;z+=27){
      if(this.reserved?.(x,z))continue;
      const start=p.positions.length;
      p.box(x,h/2,z,.17,h,.17,0x584c40);
      p.box(x,h-.3,z,1.91,.145,.14,0x3d3732);
      for(let j=-1;j<=1;j++)p.box(x+j*.75,h-.14,z,.127,.36,.127,0x3c322b);
      const pole=this.add(x,z,h,start);
      if(previous){
        const first=this.wires.positions.length;
        for(let j=-1;j<=1;j++){
          const pt=(i:number,dy:number):Point=>[x+j*.75,h+dy-(.7+j*.1)*Math.sin(i*Math.PI/12),previous!.z+i*(z-previous!.z)/12];
          for(let i=0;i<12;i++)this.wires.quad(pt(i,0),pt(i+1,0),pt(i+1,.034),pt(i,.034),0x2a2525);
        }
        this.spans.push({a:previous,b:pole,start:first,end:this.wires.positions.length});
      }
      previous=pole;
    }
  }
  mesh(scene:THREE.Scene,plain:THREE.Material,sign:THREE.Material){
    const position=(mesh:THREE.Mesh)=>
      (mesh.geometry.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.bodies=position(this.posts.mesh(scene,plain));
    this.panels=position(this.signs.mesh(scene,sign,false));
    this.lines=position(this.wires.mesh(scene,new THREE.MeshBasicMaterial({
      vertexColors:true,side:THREE.DoubleSide,
    }),false,false));
  }
  strike(from:Point3,to:Point3,radius:number) {
    const dx=to.x-from.x,dz=to.z-from.z,length=dx*dx+dz*dz;
    for(const pole of this.poles){
      if(pole.age>=0)continue;
      const x=pole.x-from.x,z=pole.z-from.z;
      const t=length ? THREE.MathUtils.clamp((x*dx+z*dz)/length,0,1):0;
      const y=from.y+t*(to.y-from.y);
      if(y>pole.height+radius || y<0)continue;
      const rx=x-dx*t,rz=z-dz*t;
      if(rx*rx+rz*rz>radius*radius && !(pole.sign>=0 && y>3.49 && Math.abs(rx)<1.65 && Math.abs(rz)<radius))continue;
      pole.age=0;
      pole.direction=Math.sign(dz||z)||1;
    }
  }
  contact(state:OnlineSnapshot,previous?:OnlineSnapshot){
    for(const p of state.players)if(p.lives>0){
      const last=previous?.players.find(prev=>prev.id===p.id);
      this.strike(last&&Math.hypot(p.x-last.x,p.z-last.z)<6?last:p,p,1.77);
    }
    for(const p of state.projectiles) {
      if(p.kind!=='cannon' && p.kind!=='mortar')continue;
      const last=previous?.projectiles.find(prev=>prev.id===p.id);
      const t=Math.min(.15,state.time-(previous?.time??state.time));
      this.strike(last??{x:p.x-p.vx*t,y:p.y-p.vy*t,z:p.z-p.vz*t},p,.32);
    }
  }
  reset(){
    for(const p of this.poles)p.age=-1;
    for(const [attr,batch] of [[this.bodies,this.posts],[this.panels,this.signs],[this.lines,this.wires]] as const) {
      attr.set(batch.positions);
      attr.needsUpdate=true;
    }
  }
  update(dt:number){
    const angle=(p:Pole)=>Math.min(1,Math.max(0,p.age)**2)*1.55*p.direction
      -(p.age>1&&p.age<1.25 ? .08*Math.sin((p.age-1)*4*Math.PI)*p.direction : 0);
    let changed=false;
    for(const p of this.poles){
      if(p.age<0||p.age>=1.25)continue;
      p.age+=dt;
      changed=true;
      const a=angle(p),s=Math.sin(a),c=Math.cos(a);
      const swing=(src:number[],dst:THREE.BufferAttribute,start:number,end:number)=>{
        for(let i=start;i<end;i+=3){
          const y=src[i+1]-.22,z=src[i+2]-p.z;
          dst.setXYZ(i/3,src[i],.22+y*c-z*s,p.z+y*s+z*c);
        }
        dst.addUpdateRange(start,end-start);
        dst.needsUpdate=true;
      };
      swing(this.posts.positions,this.bodies,p.start,p.end);
      if(p.sign>=0)swing(this.signs.positions,this.panels,p.sign,p.sign+12);
    }
    if(!changed)return;
    for(const {a,b,start,end} of this.spans){
      if(a.age<0&&b.age<0)continue;
      const dyA=7.78*(Math.cos(angle(a))-1),dzA=7.78*Math.sin(angle(a));
      const dyB=7.78*(Math.cos(angle(b))-1),dzB=7.78*Math.sin(angle(b));
      const src=this.wires.positions;
      for(let i=start;i<end;i+=3){
        const t=(src[i+2]-a.z)/27;
        this.lines.setXYZ(i/3,src[i],Math.max(.18,src[i+1]+dyA*(1-t)+dyB*t),src[i+2]+dzA*(1-t)+dzB*t);
      }
      this.lines.addUpdateRange(start,end-start);
      this.lines.needsUpdate=true;
    }
  }
}
