vec3 night(vec2 p){
    vec3 pink=vec3(1.,.08,.42), blue=vec3(.12,.62,1.);
    vec3 sky=vec3(.042,.016,.18);
    p.y+=.095;
    vec2 q=p-vec2(id==13 ? .29+.05*sin(t) : .1*sin(t),.15);
    float r=length(q);
    sky+=vec3(.82,.12,.36)*exp(-3.9*r);
    float sun=1.-smoothstep(.212,.215,r);
    sun*=smoothstep(.0,.12,fract(26.*p.y-t/tau)-.4+2.1*p.y);
    sky+=sun*mix(pink,vec3(1.,.91,.23),sat(3.*p.y));
    vec2 pos=p*28.;
    sky+=white*star(fract(pos)-.5)*step(.8,hash(floor(pos)))*(.7+.3*sin(t*3.+pos.x));
    float ridge=.42*abs(p.x)+.14*fbm(16.*vec2(p.x,.15)+orbit(t)*.3)-.11;
    sky=mix(sky,vec3(.086,.02,.23)+blue*.32*exp(-60.*abs(p.y-ridge)),1.-smoothstep(ridge,ridge+.004,p.y));
    if(id==13){
        float col=floor(p.x*26.);
        float height=.021+(.24-.21*smoothstep(-.6,.2,p.x))*hash(vec2(col,5.));
        if(p.y<height){
            vec2 windows=vec2(108.,85.)*p;
            float lit=step(.66,hash(floor(windows)))*step(.47,fract(windows.y))*step(.48,fract(windows.x));
            sky=vec3(.06,.02,.17)+lit*vec3(.94,.47,.32);
        }
    }
    if(p.y<0.){
        float z=1./(.013-p.y);
        if(id==12){
            vec2 grid=abs(fract(vec2(p.x*z*1.8,z*.56-8.*t/tau)+.5)-.5);
            float line=min(grid.x,grid.y);
            sky=vec3(.08,.02,.19)+mix(blue,pink,sat(abs(p.x)*2.))*(exp(-18.*line)+.16*exp(-4.*line));
            sky=mix(sky,vec3(.68,.12,.52),smoothstep(9.,22.,z));
        }else{
            float rip=fbm(vec2(p.x*12.,z*4.)+.7*orbit(2.*t));
            sky=vec3(.03,.04,.24)+blue*.49*rip;
            sky+=mix(pink,vec3(1.,.82,.11),rip)*exp(-4.*abs(q.x))*smoothstep(.32,.75,rip)*1.6;
        }
    }
    sky+=pink*.55*exp(-40.*abs(p.y));
    return id==13 ? sky.brg*vec3(.62,1.,1.)+sky*.28 : sky;
}
vec3 optical(vec2 p){
    float r=length(p),a=atan(p.y,p.x);
    float wave=2.4*sin(4.*p.y+t)+1.6*cos(5.*p.x-2.*t);
    float s=sin(41.*p.x+wave+4.*sin(7.*p.x+t))*sin(32.*p.y+wave);
    if(id==15)s=sin(17.*a+34.*r-2.*t+2.*sin(20.*r+2.*t))*cos(27.*r-t);
    vec3 paper=id==14?vec3(1.,.87,.69):vec3(.78,1.,.27);
    vec3 ink=id==14?vec3(.09,.06,.21):vec3(.08,.02,.18);
    return mix(ink,paper,smoothstep(-.09,.09,s))*(.76+.21*sin(wave+r*10.));
}
vec3 oil(vec2 p){
    vec2 q=p*2.;
    for(int i=1;i<6;i++){
        float j=float(i);
        q+=.71/j*vec2(sin(q.y*j+sin(t)+j),cos(q.x*j+cos(t)+2.*j));
    }
    if(id==17){
        float density=0.;
        for(int i=0;i<13;i++){
            float j=float(i);
            vec2 delta=p+.13*q-vec2(.93*cos(j*7.7+sin(t+j)),.58*sin(j*5.+t));
            density+=.012/(.008+dot(delta,delta));
        }
        return mix(vec3(.08,.01,.21),.5+.5*cos(vec3(1.,3.,0.)+density*3.),
                   smoothstep(.56,.6,density)) + vec3(.92,.32,.78)*exp(-15.*abs(density-.59));
    }
    float v=fbm(q+.36*orbit(t))+sin(3.*q.x-t)*.17;
    vec3 hue=vec3(.0,1.1,2.8);
    vec3 c=.52+.48*cos(12.*v+hue);
    c*=.29+.78*smoothstep(.13,.86,v);
    c+=white*(.38*exp(-26.*abs(v-.43))+.55*exp(-48.*abs(v-.7)));
    return c;
}
void main(){
    finish(id<=13 ? night(uv) : id<=15 ? optical(uv) : oil(uv));
}
