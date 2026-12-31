// Shallow flooded architecture. The water plane splits the primary and reflected rays.
float box(vec3 p,vec3 b){
    vec3 q=abs(p)-b;
    return length(max(q,0.))+min(0.,max(q.x,max(q.y,q.z)));
}
float map(vec3 p){
    vec3 q=p;
    if(id==0){
        q.z=mod(p.z+2.,4.)-2.;
        float opening=length(vec2(q.x,max(q.y-1.7,0.)))-2.04;
        float wall=max(abs(q.z)-.34,-opening);
        return min(max(wall,p.y-5.),abs(p.y-5.)-.13);
    }
    if(id==1){
        float j=clamp(floor((p.z+.2)/.42),0.,21.);
        float d=100.;
        for(int k=-1;k<=1;k++){
            float h=clamp(j+float(k),0.,21.);
            d=min(d,box(p-vec3(0,.195*h,.42*h),vec3(1.04,.098,.21)));
        }
        return min(d,length(p-vec3(-2.8,2.+.48*sin(t),3.))-.74);
    }
    if(id==2){
        q.y-=1.82+.2*sin(t);
        q.xz=rot(.54*sin(t))*p.xz;
        float door=max(box(q,vec3(1.,1.55,.14)),-box(q,vec3(.86,1.42,.3)));
        return min(door,box(q-vec3(0,0,.12),vec3(.88,1.44,.02)));
    }
    q.x=abs(p.x)-3.8;
    q.z=mod(p.z+2.,4.)-2.;
    float shaft=length(q.xz)-.54-.028*cos(18.*atan(q.z,q.x));
    return min(max(shaft,p.y-4.),box(q-vec3(0,4.,0),vec3(.81,.21,.81)));
}
vec3 sky(vec3 d){
    vec3 high=id==3 ? vec3(.055,.045,.28) : id==1 ? vec3(.13,.46,.93) : vec3(.42,.24,.87);
    vec3 low=id==3 ? vec3(.88,.28,.58) : vec3(1.,.73,.66);
    vec3 c=mix(low,high,smoothstep(-.08,.52,d.y));
    vec2 st=d.xy/max(.3,abs(d.z));
    float clouds=fbm(st*vec2(3.,6.)+.46*orbit(t));
    c=mix(c,id==3 ? vec3(.52,.23,.69) : vec3(1.,.93,.97),smoothstep(.45,.71,clouds)*.88);
    vec2 sun=id==1 ? vec2(.32,.45) : id==2 ? vec2(-.42,.27) : vec2(0,.18);
    float r=length(st-sun);
    float radius=id==3 ? .143 : .075;
    c+=vec3(1.,.63,.31)*(.43*exp(-7.*r)+.85*(1.-smoothstep(radius,radius+.002,r)));
    return c;
}
vec3 trace(vec3 o,vec3 d,float end, out bool hit){
    hit=false;
    float l=.01;
    vec3 p;
    for(int i=0;i<115;i++){
        p=o+l*d;
        float h=map(p);
        if(h<.002)break;
        l+=h*.86;
        if(l>end) return sky(d);
    }
    if(map(p)>.005)return sky(d);
    hit=true;
    if(id==2 && abs(p.x)<1.12 && abs(p.y-1.82-.2*sin(t))<1.42 &&
       abs((rot(.54*sin(t))*p.xz).x)<.858){
        return vec3(.36,.85,.99)+.48*vec3(1.,.7,.6)*smoothstep(.3,.72,fbm(p.xy*1.8+orbit(t)));
    }
    vec2 e=vec2(.003,0);
    vec3 n=normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));
    vec3 grid=abs(fract(p*4.+.014)-.5);
    float grout=max(max(grid.x*(1.-abs(n.x)),grid.y*(1.-abs(n.y))),grid.z*(1.-abs(n.z)));
    float light=.48+.43*dot(n,normalize(vec3(.84,.92,-.36)));
    vec3 c=mix(vec3(.31,.24,.58),vec3(1.,.88,.78),light);
    if(id==1 && p.x< -1.2)c=mix(vec3(.95,.25,.53),white,light*.82);
    else c*=1.-.27*smoothstep(.455,.5,grout)*(1.-smoothstep(4.,16.,l));
    if(id==0)c+=vec3(.96,.59,.36)*sq(sat(1.-abs(p.x+1.7+.37*p.y)))*.62;
    float caustic=abs(sin(12.*p.y+4.*sin(p.x*3.+p.z*(tau*.75)+t)+2.*sin(p.z*tau-t)));
    c+=vec3(.21,.7,.74)*exp(-1.4*abs(p.y))*(.35+.65*exp(-5.*caustic));
    return mix(c,sky(d),1.-exp(-.029*l));
}
void main(){
    vec3 o=vec3(id==1 ? 3.8+.9*sin(t) : .33*sin(t),1.16+.16*cos(t),id==0||id==3 ? -2.+4.*(t/tau) : -5.6+.46*cos(t));
    vec3 d=normalize(vec3(uv.x-.052*sin(t),uv.y+(id==1?.12:id==2?.10:-.05),.87));
    if(id==1)d.xz=rot(.41)*d.xz;
    float dist=o.y/max(.0001,-d.y);
    bool hit;
    vec3 c=trace(o,d,min(dist,50.),hit);
    if(!hit && dist<60.){
        vec3 p=o+d*dist;
        vec2 u=p.xz;
        if(id==0||id==3)u.y-=4.*t/tau;
        vec2 rip=vec2(fbm(u*vec2(3.,9.)+orbit(t)),fbm(u*vec2(4.,13.)+orbit(-t)))-.5;
        vec3 reflected=normalize(vec3(d.x+rip.x*.10*(1.-smoothstep(5.,24.,dist)),d.y*-1.,d.z));
        reflected.y+=rip.y*.16*(1.-smoothstep(5.,24.,dist));
        c=trace(p+vec3(0,.008,0),reflected,50.,hit);
        float f=pow(1.-abs(d.y),3.);
        c=mix(id==3?vec3(.05,.16,.48):vec3(.06,.69,.78),c,.51+.49*f);
        c+=vec3(.3,.68,.75)*smoothstep(.63,.86,rip.x+.5)*(1.-smoothstep(3.,17.,dist));
    }
    finish(c);
}
