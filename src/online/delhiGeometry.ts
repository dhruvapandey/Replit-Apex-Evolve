import * as THREE from 'three';

export type Point = [number,number,number];
type UV = [number,number,number,number];
const tile: UV = [0,0,1,1];
const color = new THREE.Color();

// Batch all the disconnected architectural trim, roads and street furniture by
// material, retaining separate culling and damage state on individual blocks.
export class Batch {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];

  quad(a:Point,b:Point,c:Point,d:Point,tint = 0xffffff,[s,t,u,v]:UV = tile) {
    const n = this.positions.length / 3;
    this.positions.push(...a,...b,...c,...d);
    this.indices.push(n,n+1,n+2,n,n+2,n+3);
    color.setHex(tint);
    for(let i=0;i<4;i++) this.colors.push(color.r,color.g,color.b);
    this.uvs.push(s,t,u,t,u,v,s,v);
  }

  floor(x:number,y:number,z:number,w:number,d:number,tint:number,uv?:UV) {
    const l=x-w/2,r=x+w/2,n=z-d/2,f=z+d/2;
    this.quad([l,y,f],[r,y,f],[r,y,n],[l,y,n],tint,uv);
  }

  box(x:number,y:number,z:number,w:number,h:number,d:number,tint:number,texSize?:number) {
    const l=x-w/2,r=x+w/2,n=z-d/2,f=z+d/2,b=y-h/2,t=y+h/2;
    const front: UV = texSize ? [0,0,w/texSize,h/texSize] : tile;
    const side: UV = texSize ? [0,0,d/texSize,h/texSize] : tile;
    this.quad([l,b,f],[r,b,f],[r,t,f],[l,t,f],tint,front);
    this.quad([r,b,n],[l,b,n],[l,t,n],[r,t,n],tint,front);
    this.quad([r,b,f],[r,b,n],[r,t,n],[r,t,f],tint,side);
    this.quad([l,b,n],[l,b,f],[l,t,f],[l,t,n],tint,side);
    this.floor(x,t,z,w,d,tint);
    this.floor(x,b,z,-w,d,tint);
  }

  spin(x:number,y:number,z:number,profile:[number,number][],tint:number,steps=12) {
    for(let i=0;i<steps;i++) {
      const pt=([r,h]:[number,number],j:number):Point=>[x+r*Math.sin(j*2*Math.PI/steps),y+h,z+r*Math.cos(j*2*Math.PI/steps)];
      for(let k=1;k<profile.length;k++) {
        const a=profile[k-1],b=profile[k];
        this.quad(pt(a,i),pt(a,i+1),pt(b,i+1),pt(b,i),tint);
      }
    }
  }

  mesh(parent:THREE.Object3D, material:THREE.Material, cast=true, receive=true) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions,3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs,2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors,3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }
}
