// One revolution of t is eight seconds at normal speed. Use integer harmonics
// and whole texture repeats so the visual phase wraps even in silence.
export const acid = {
  'Melt club': `
    vec2 q=p;
    q.x+=.06*sin(t*2.+p.y*7.);
    q.y-=smoothstep(.3,.85,q.y)*(.10+.23*low)*(.5+.5*cos(q.x*31.+t*3.));
    q/=.74+.09*low+.045*hit;
    float r=length(q);
    float a=atan(q.y,q.x+.001);
    float checks=sin(a*12.+t*4.+r*3.)*sin(14.*r-6.*t);
    vec3 bg=vec3(.52,.02,.94)*smoothstep(-.08,.08,checks)*(.51+.28*air);
    vec2 eye=(abs(q)-vec2(.31,.26))*vec2(2.,1.);
    float holes=smoothstep(.17,.20,length(eye)+step(0.,q.y));
    float smile=abs(length(q+vec2(0.,.05))-.65);
    float ink=min(holes,smoothstep(.04,.066,smile+step(q.y,.14)));
    float rim=beam(38.*(r-1.07));
    vec3 yellow=vec3(.95,1.,.012);
    return mix(yellow*ink,bg,smoothstep(.94,.963,r))+yellow*rim*(.6+hit); `,

  '303 steps': `
    vec2 g=uv*vec2(16.,8.);
    float i=floor(g.x);
    float play=abs(mod(16.*t/6.283185-i+8.,16.)-8.);
    float pulse=1.-smoothstep(.2,3.2,play);
    float note=floor(3.5+2.5*sin(i*4.3+2.*t));
    vec2 tile=abs(fract(g)-.5);
    float pad=1.-smoothstep(.37,.42,max(tile.x,tile.y));
    float activeNote=1.-step(.5,abs(floor(g.y)-note));
    float lamp=step(7.,g.y)*step(mod(i,4.),.5);
    float dotLed=beam(8.*length(tile));
    vec3 plastic=vec3(.07,.05,.13)+vec3(.26,.08,.01)*pulse;
    vec3 key=mix(vec3(.95,.13,.02),vec3(.65,1.,.02),pulse);
    float trace=beam(22.*(g.y-note-.5-(.12+.23*hit+.22*low)*sin(g.x*8.-8.*t)));
    return pad*(plastic+key*(activeNote*(.62+.38*hit)+lamp)+dotLed*(air+pulse))
      +vec3(1.,.89,.42)*trace; `,

  'Resonance bath': `
    vec2 q=p+vec2(.26,-.21)*sin(p.yx*4.+vec2(t,-2.*t));
    float h=sin(q.x*5.-2.*t)+cos(q.y*5.+3.*t)+.6*sin(5.*(q.x-q.y)+t);
    float w=h*(2.+low)+t*2.+.58*hit;
    float wax=smoothstep(-.1,.1,sin(w));
    float rim=beam(8.*cos(w+.9));
    vec3 ink=mix(vec3(.11,.005,.28),vec3(.94,.015,.35),wax);
    return ink*(.54+.43*cos(h*3.+t))+vec3(.65,1.,.04)*rim*(.9+air)
      +vec3(.98,.7,.91)*beam(14.*sin(w)); `,

  'Hazard rotor': `
    float r=length(p);
    float a=atan(p.y,p.x+.001);
    float z=r-.15*low-.04*hit;
    float sector=sin(9.*a+5.*t+4.*sin(z*5.-t));
    float belt=sin(z*14.-4.*t);
    float blades=smoothstep(-.08,.08,sector)*smoothstep(-.1,.1,belt);
    float tape=beam(6.*(belt+.55))*step(sector,.1);
    vec3 ember=vec3(1.,.18+.45*low,.008);
    return smoothstep(.05,.26,r)*(ember*(blades+.35*tape)+
      vec3(1.,.81,.52)*beam(13.*belt)*(.62+hit+air*.45)); `,

  'Warehouse grid': `
    #ifdef GRID_TABLE
    vec2 q=abs(p+drift)*vec2(.68,1.);
    float z=1./(.18+max(q.x,q.y));
    float lane=min(q.x,q.y)*z;
    vec4 line=texture2D(img,vec2(z/6.,.5));
    float rails=texture2D(img,vec2(lane,.5)).a;
    float grid=line.r;
    float laser=beam(32.*(lane-line.g));
    float fade=line.b;
    #else
    vec2 q=p+vec2(.28*sin(t),.14*cos(2.*t));
    float r=max(abs(q.x)*.68,abs(q.y));
    float z=1./(.18+r);
    float lane=min(abs(q.x)*.68,abs(q.y))*z;
    float rails=beam(5.*sin(lane*21.99));
    float depth=z*(5.+low)+4.*t+.6*hit;
    float grid=beam(6.*sin(depth));
    float laser=beam(32.*(lane-.48-.34*cos(2.*t+z)));
    float fade=smoothstep(.08,.45,r);
    #endif
    vec3 mint=vec3(.08,1.,.61);
    return fade*(mint*(.55*rails+grid*(.75+hit)+.13*low)
      +vec3(.96,.04,1.)*laser*(1.+air)+vec3(.92,1.,.76)*rails*grid); `,
}

export const acidCamera = {
  'Xerox riot': `
    float row=floor(uv.y*24.);
    float offset=(.012+.09*hit)*sin(5.*row+4.*t);
    vec2 q=uv+vec2(offset,0.);
    vec3 mask=bodyAt(q).rgb;
    float split=bodyAt(q+vec2(.025+.055*low,0.)).r;
    float tape=sin(p.x*14.+p.y*10.-4.*t);
    float ink=smoothstep(.3,.65,mask.r);
    vec3 printInk=mix(vec3(.95,.008,.23),vec3(.92,1.,.14),ink);
    return printInk*(.12+.77*ink+.28*step(.12,tape))+
      vec3(.03,.91,1.)*(abs(split-ink)+.57*mask.g+air*.18); `,

  'Body kaleid': `
    #ifdef FOLDED_ANGLE
    // The eight petals repeat every octant. Rotate once, then evaluate
    // atan on [0,1] using an odd polynomial (error below .00002 rad).
    vec2 axis=vec2(p.x+.001,p.y);
    vec2 v=abs(mat2(spin.x,spin.y,-spin.y,spin.x)*axis);
    float u=min(v.x,v.y)/max(.00001,max(v.x,v.y)), u2=u*u;
    float a=u*(.999866+u2*(-.3302995+u2*(.180141+u2*(-.085133+.0208351*u2))));
    float wobble=spin.z;
    #else
    float a=atan(p.y,p.x+.001)+.23*sin(t);
    float wobble=.17*sin(2.*t);
    #endif
    float r=length(p)*(.87-.14*low);
    float petal=abs(fract(a*1.27323954)-.5);
    vec2 q=vec2(petal*2.,abs(1.-mod(r+wobble,2.)));
    vec3 m=texture2D(img,q).rgb;
    float seam=beam(35.*(petal-.31-.09*hit));
    vec3 dye=mix(vec3(.52,.015,1.),vec3(.02,1.,.8),m.r);
    return dye*(.12+.68*m.r+.44*m.g+seam*(.5+air))
      +vec3(.96,.18,.48)*beam(7.*sin(r*17.-4.*t))*(.47+hit); `,

  'Rave press': `
    vec2 cells=framing.xy*18.;
    vec2 grid=uv*cells;
    vec3 m=bodyAt((floor(grid)+.5)/cells).rgb;
    float ripple=sin(length(p)*12.-4.*t);
    float radius=.14+.055*ripple+.24*m.r+.12*low+.055*hit;
    float disc=1.-smoothstep(radius-.05,radius,length(fract(grid)-.5));
    vec3 dye=mix(vec3(.14,.18,1.),vec3(1.,.08,.61),m.g);
    return disc*(mix(dye,vec3(.89,1.,.14),m.r)*(.88+.4*air)+.37*m.b); `,

  'Voltage fence': `
    vec3 m=bodyAt(uv).rgb;
    float wave=sin(10.*p.y+3.*t)+.4*sin(24.*p.y-5.*t);
    float v=p.x*22.+wave*(.45+low+2.*m.r)+m.r*(2.+hit);
    float gate=beam(6.*cos(v));
    float sweep=beam(9.*(p.y-.86*cos(2.*t)));
    vec3 acidGreen=vec3(.51,1.,.015);
    return acidGreen*(gate*(.52+hit)+sweep*(.22+air)+.12*m.g)
      +vec3(.42,.05,1.)*m.r*(.55+gate)+vec3(.91,1.,.84)*abs(m.r-m.g); `,

  'Afterburn': `
    float drift=(.04+.1*low)*sin(7.*p.x+2.*t);
    float now=bodyAt(uv).r;
    float tail=bodyAt(uv+vec2(drift,.08+.09*hit)).g;
    float ash=bodyAt(uv+vec2(-drift,.18+.16*low)).b;
    float flame=sin(15.*p.x+3.*sin(6.*p.y+3.*t)+t);
    float coal=beam(8.*(p.y-.76-.16*flame+.26*low));
    vec3 fire=vec3(1.,.085,.006)*(tail+.65*ash+coal+.11*(1.+flame));
    return fire+vec3(1.,.67,.06)*tail*(.4+.55*hit+.32*flame)
      +vec3(.95,.04,.48)*now*(.81+.18*air)+vec3(.12,.04,.9)*ash; `,
}

export const acidNames = Object.keys(acid)
export const acidModes = Object.keys(acidCamera)
