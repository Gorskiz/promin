import { chromaName } from './chroma.js'

// A moving camera passes through a succession of hinged, cut-glass irises.
// Ring identity stays fixed as it approaches. Only distant rings are born,
// and the near ones leave the frustum before their geometry is recycled.
export const prismName = 'Prism descent'
// Only substitute a full-wall kaleidoscope. Never paint over other mappings.
export function prismWall(p, output) {
  const scene = p.scenes[p.active], wall = p.surfaces[0]
  const layer = wall && scene.layers[wall.id]
  if (!layer || ![prismName, chromaName, 'Crystal orbit'].includes(layer.source) ||
      !layer.span || layer.routes?.length || (layer.opacity ?? 1) !== 1 ||
      scene.relay || scene.wallPulse || p.solo || p.grid || p.mix || p.fx?.length ||
      wall.blank || wall.hidden || (wall.output && wall.output !== output) ||
      wall.mask?.length || wall.mesh || wall.curves || wall.bendX || wall.bendY ||
      (wall.shape && wall.shape !== 'Quad') || wall.left || wall.right || wall.top || wall.bottom)
    return false
  return wall.points.every(([x,y],i) => x === (i === 1 || i === 2 ? 1 : 0) && y === (i >= 2 ? 1 : 0)) &&
    p.surfaces.slice(1).every(s => !s.blank && scene.layers[s.id]?.opacity === 0 &&
      !scene.layers[s.id].routes?.length)
}
const { sin, cos, PI, sqrt, floor, min, max } = Math
const tau = PI*2
const stride = 11
const capacity = 12*14*12*3*stride
const clamp = x => min(1,max(0,x))
const random = n => {
  const x = sin(n*112.731+32.18)*43758.5453
  return x-floor(x)
}

const vertex = `
  attribute vec3 point;
  attribute vec3 color;
  attribute vec3 edge;
  attribute vec2 glass;
  uniform vec2 lens;
  varying mediump vec3 dye;
  varying mediump vec3 distanceToEdge;
  varying mediump vec2 reflection;
  void main() {
    gl_Position=vec4(point.xy*lens,point.z*.99-.12,point.z);
    dye=color;
    distanceToEdge=edge;
    reflection=glass;
  }`

const fragment = `
  precision mediump float;
  varying vec3 dye;
  varying vec3 distanceToEdge;
  varying vec2 reflection;
  uniform vec2 sparkle;
  void main() {
    float d=min(distanceToEdge.x,min(distanceToEdge.y,distanceToEdge.z));
    float rim=1./(1.+1.55*d*d);
    float bevel=1./(1.+.037*d*d);
    float band=abs(fract(reflection.x)-.5);
    float sheen=1./(1.+160.*band*band);
    float line=1./(1.+14000.*band*band);
    vec3 ice=vec3(.68,.95,1.);
    vec3 rgb=dye*(.68+sheen*.89+bevel*.48);
    rgb+=dye.brg*(.36*sheen+.42*bevel);
    vec3 split=abs(fract(reflection.x+vec3(.19,.23,.27))-.5);
    rgb+=reflection.y*(.32+sparkle.y*dye.gbr)/(1.+1450.*split*split);
    rgb+=reflection.y*(ice*(line*.49+rim*sparkle.x)+dye.gbr*sheen*sparkle.y);
    gl_FragColor=vec4(rgb,1.);
  }`

// CPU projection is used only to size luminous edges in display pixels.
// The GPU interpolates facet colors and reflections in perspective and
// depth-tests the interlocking prisms in one draw.
export function prismMesh() {
  const buffer=new Float32Array(capacity)
  let cursor,scale,lightX,lightY,lightZ,gloss
  function facet(a,b,c,hue,energy,shine) {
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2]
    const vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2]
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx
    const inv=1/sqrt(nx*nx+ny*ny+nz*nz+.0000001)
    const light=(nx*lightX+ny*lightY+nz*lightZ)*inv
    const strength=(.21+.94*light*light)*energy
    const angle=hue+1.43*light
    const r=.52+.48*cos(angle), g=.52+.48*cos(angle-2.0944), bColor=.52+.48*cos(angle+2.0944)
    const ax=a[0]/a[2], ay=a[1]/a[2], bx=b[0]/b[2], by=b[1]/b[2], cx=c[0]/c[2], cy=c[1]/c[2]
    const area=scale*Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax))
    const stripe=gloss+light*1.5
    for(let i=0;i<3;i++) {
      const v=i===0?a:i===1?b:c
      const x=i===0?cx-bx:i===1?ax-cx:bx-ax
      const y=i===0?cy-by:i===1?ay-cy:by-ay
      const altitude=min(220,area/sqrt(x*x+y*y+.000001))
      const gain=strength*v[3]
      buffer[cursor++]=v[0]
      buffer[cursor++]=v[1]
      buffer[cursor++]=v[2]
      buffer[cursor++]=gain*(.036+r*r)
      buffer[cursor++]=gain*(.028+g*g)
      buffer[cursor++]=gain*(.06+bColor*bColor)
      buffer[cursor++]=i===0?altitude:0
      buffer[cursor++]=i===1?altitude:0
      buffer[cursor++]=i===2?altitude:0
      buffer[cursor++]=stripe+v[4]
      buffer[cursor++]=shine
    }
  }
  return function build(t,[bass,kick,air],pixels) {
    cursor=0
    scale=pixels/2
    const travel=.43*t+.48*sin(.37*t)+.31*sin(.137*t)+.09*bass+.046*kick
    const roll=.17*t+.68*sin(.29*t)
    const spectrum=.41*t+1.6*sin(.17*t)+.9*sin(.071*t)
    const sway=.12+.13*sin(.23*t)
    lightZ=.65
    for(let ring=floor(travel)-3;ring<=floor(travel)+8;ring++) {
      const depth=ring-travel
      if(depth>=7) break
      const z=Math.exp(.58*depth)
      const seed=ring*19
      const count=4+floor(random(seed)*11)
      const sector=tau/count
      const phase=ring*2.391+t*(.36+random(seed+1)*.45)
      const twist=sin(phase*.53)
      const rot=roll+random(seed+2)*tau+twist*.58+depth*(random(seed+3)-.5)
      const aperture=.68+.21*cos(phase)+.08*sin(phase*1.83)-.07*kick
      const outer=1.46+.23*sin(phase*.77)
      const sweep=(.22*twist+.22*sin(phase*1.2))*sector
      const fold=.24+.54*random(seed+4)+.22*sin(phase)
      const width=.35+.14*cos(phase*.89)+.045*bass
      const lift=.24*sin(phase*1.38)
      const hue=spectrum+random(seed+5)*4.3+.55*sin(phase)
      const fog=clamp((7-depth)*.64)
      const exit=.31*max(0,-depth-1.15)**2
      const shine=(.55+.26*air+.18*kick)*fog
      const light=fog*(.81+.3*bass+.16*kick)
      const dx=sway*sin(.48*t+depth*.54)+.17*z*sin(.24*t)
      const dy=sway*cos(.31*t+depth*.49)+.115*z*cos(.33*t)
      gloss=(t*.23)%1+.4*sin(phase)+.17*air
      const key=.85*t+.81*sin(phase)
      for(let i=0;i<count;i++) {
        const angle=rot+i*sector
        lightX=.38*(cos(angle+key)+cos(key))
        lightY=.38*(sin(angle+key)+sin(key))
        function point(r,offset,d,luminance,uv) {
          r+=exit
          return [dx+cos(angle+offset)*r,dy+sin(angle+offset)*r,z*d,luminance,uv]
        }
        const tip=point(aperture,0,1-fold*.32,1.35,.06)
        const peak=point(outer,sweep,.79,.84,.92)
        const base=point(aperture+.08,0,1+fold*.78,.25,.75)
        const foot=point(outer+.1,sweep,1.28,.32,1.43)
        for(const sign of [-1,1]) {
          const blade=sector*sign*width
          const edge=point(.97+.13*twist,blade,1+sign*lift,.35,.38)
          const far=point(outer+.25,blade+sweep,1.15+sign*lift,1.22,1.21)
          facet(tip,edge,peak,hue,light,shine)
          facet(peak,edge,far,hue+.56,light*.76,shine)
          facet(edge,tip,base,hue+2.22,light*.9,shine)
          facet(edge,base,foot,hue+2.79,light*.54,shine)
          facet(edge,foot,far,hue+2.04,light*.68,shine)
          facet(foot,peak,far,hue+.26,light*.48,shine)
        }
      }
    }
    return buffer.subarray(0,cursor)
  }
}

export function prismRenderer(gl,program) {
  const pg=program(gl,vertex,fragment,['point','color','edge','glass'])
  const lens=gl.getUniformLocation(pg,'lens'), sparkle=gl.getUniformLocation(pg,'sparkle')
  const build=prismMesh()
  // Avoid reallocating a different size vertex store on every frame. Rotate
  // through three fixed stores so the GPU can finish reading the last draw.
  const meshes=Array.from({length:3},()=>{
    const mesh=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh)
    gl.bufferData(gl.ARRAY_BUFFER,capacity*Float32Array.BYTES_PER_ELEMENT,gl.DYNAMIC_DRAW)
    return mesh
  })
  let next=0
  return (t,audio,aspect,width,height) => {
    gl.viewport(0,0,width,height)
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.clearColor(.004,.002,.022,1)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    gl.useProgram(pg)
    gl.uniform2f(lens,min(1,1/aspect),min(1,aspect))
    gl.uniform2f(sparkle,.78+.36*audio[1],.74+.53*audio[2])
    const data=build(t,audio,min(width,height))
    gl.bindBuffer(gl.ARRAY_BUFFER,meshes[next])
    next=(next+1)%meshes.length
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data)
    for(let i=0;i<4;i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,i===3?2:3,gl.FLOAT,false,stride*4,i*12)
    }
    gl.drawArrays(gl.TRIANGLES,0,data.length/stride)
    gl.disableVertexAttribArray(2)
    gl.disableVertexAttribArray(3)
    gl.disable(gl.DEPTH_TEST)
  }
}

// Keep the original geometry and music response if the GPU repeatedly drops
// the output. Paint far-to-near with flat faces instead of GPU reflections.
export function softwarePrism(canvas) {
  const ctx = canvas.getContext('2d', {alpha:false, willReadFrequently:true})
  const build = prismMesh()
  const order = []
  return (room, time, output, level, editing, clock) => {
    const {width, height} = canvas
    ctx.fillStyle = 'black'
    ctx.fillRect(0,0,width,height)
    if (room.black || room.intensity === 0) return
    const layer = room.scenes[room.active].layers[room.surfaces[0].id]
    const bands = clock.bands || {}
    const audio = layer.react ? [bands.bass || level, bands.kick || 0, bands.hat || 0] : [0,0,0]
    const t = max(0,time-room.start)*.001*(layer.speed ?? 1)
    const size = min(width,height)
    const vertices = build(t,audio,size)
    order.length = 0
    const depth = i => vertices[i+2]+vertices[i+13]+vertices[i+24]
    for (let i=0;i<vertices.length;i+=33) order.push(i)
    order.sort((a,b) => depth(b)-depth(a))
    const brightness = clamp(room.intensity ?? 1)
    const chroma = layer.source === chromaName
    const gain = 126*brightness
    ctx.save()
    ctx.translate(width/2,height/2)
    ctx.strokeStyle = chroma ? 'rgba(4,68,39,'+(.48*brightness)+')' :
      'rgba(160,215,255,'+(.44*brightness)+')'
    for (const i of order) {
      const channel = n => Math.round(gain*(vertices[i+n]+vertices[i+n+11]+vertices[i+n+22]))
      const r=channel(3), g=channel(4), b=channel(5)
      if (chroma) {
        // Keep the same low light level if the HDMI renderer falls back.
        const scale = 176/(145+max(r,g,b))
        ctx.fillStyle = 'rgb('+Math.round(scale*max(r,.44*b))+','+
          Math.round(scale*.21*g)+','+Math.round(scale*max(b,.1*r))+')'
      } else ctx.fillStyle = 'rgb('+r+','+g+','+b+')'
      ctx.beginPath()
      for (let j=i;j<i+33;j+=11) {
        const f = size/(2*vertices[j+2])
        ctx.lineTo(vertices[j]*f,-vertices[j+1]*f)
      }
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }
}
