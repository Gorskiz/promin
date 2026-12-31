// Glass, surf, swimming fish and glossy desktop hills.
vec3 bubble(vec3 c,vec2 p,float scale){
    float r=length(p);
    if(r>1.12)return c;
    float edge=1.-smoothstep(.98,1.,r);
    vec3 tint=.54+.46*cos(5.*p.y+vec3(.5,2.,4.));
    vec3 glass=.75*c+.16*tint+.1;
    glass+=pow(min(r,1.),6.)*(.43*tint+.3);
    glass+=white*pow(max(0.,1.-length((p-vec2(-.24,.55))*vec2(.93,2.))),1.6);
    glass+=white*exp(-18.*abs(r-.86))*max(0.,-p.y);
    return mix(c,glass,edge)+star(p-vec2(.69,.69))*scale;
}
vec3 fish(vec3 c,vec2 p,float seed){
    p.y+=.085*sin(6.*p.x+seed+8.*t)*(.8-p.x);
    float tail=abs(p.y)-.58*(-p.x-.62);
    float side=length(p*vec2(1.,1.84));
    float shape=min(side-1.,max(tail,-1.52-p.x));
    float stripe=abs(sin(5.3*p.x+.47*cos(6.*p.y)+.7));
    vec3 col=mix(vec3(1.,.38,.025),vec3(.98,.94,.78),1.-smoothstep(.3,.45,stripe));
    col*=.45+.55*smoothstep(.32,.52,abs(stripe-.45)+.32);
    col*=1.+.63*p.y;
    col=mix(col,vec3(.05,.085,.18),1.-smoothstep(.07,.1,length(p-vec2(.62,.09))));
    return mix(c,col,1.-smoothstep(-.03,.03,shape));
}
void main(){
    vec2 p=uv;
    float y=p.y+.5;
    vec3 c=mix(vec3(.02,.14,.62),vec3(.05,1.,.94),y);
    if(id==8){
        float caustic=fbm(p*vec2(6.,19.)+orbit(t));
        c+=vec3(.28,.69,.9)*exp(-18.*abs(caustic-.54))*pow(y,4.);
        float ray=fbm(vec2((p.x-.39)/max(.1,.93-p.y)*12.+sin(t),tanh(p.y)));
        c+=vec3(.29,.56,.54)*pow(ray,2.)*y;
        for(int i=0;i<12;i++){
            float j=float(i), s=.04+.006*j;
            vec2 center=vec2(fract(t/tau+.382*j)*2.6-1.3,.31*sin(j*32.+.4)+.056*cos(t*2.+j));
            c=fish(c,(p-center)/s,j);
        }
    }else if(id==9){
        c=mix(vec3(.85,1.,.99),vec3(.01,.39,.95),y*1.29);
        float cloud=fbm(p*vec2(3.,7.)+.29*orbit(t));
        c=mix(c,white,smoothstep(.45,.72,cloud));
        for(int i=0;i<4;i++){
            float j=float(i);
            float h=-.08-.085*j+.13*sin(3.8*p.x+j*2.+.45*sin(t+j));
            vec3 hill=mix(vec3(.04,.56,.19),vec3(.86,1.,.05),exp(6.*(p.y-h)));
            c=mix(c,hill,1.-smoothstep(h,h+.002,p.y));
        }
        c+=vec3(1.,.97,.56)*(.1/max(.06,length(p-vec2(-.43,.22))));
    }else if(id==10){
        c=mix(vec3(.015,.075,.51),vec3(.035,.82,.91),1.-y);
        for(int i=0;i<28;i++){
            float j=float(i)/28.;
            float h=.23*sin(p.x*3.+t+1.65*j)+.09*cos(5.*p.x-t*2.+j*5.)-.08;
            float w=p.y-h;
            c=mix(c,mix(vec3(.08,.37,.96),vec3(.47,1.,.55),j),.22*exp(-abs(w)*16.));
            c+=vec3(.33,.78,1.)*(.16*exp(-abs(w)*160.)+.48*band(w,.001));
        }
    }else{
        vec2 q=p-.1*orbit(t);
        float r=length(q);
        float w=cos(45.*r-4.*t+2.*sin(13.*r-t*2.));
        c=mix(vec3(.01,.23,.64),vec3(.15,.95,.89),.52+.44*w);
        c+=white*pow(.5+.5*w,12.)*.65;
        c=mix(c,vec3(.018,.34,.96)+.33*q.y,1.-smoothstep(.31,.312,r));
        c=bubble(c,q/.314,2.);
    }
    for(int i=0;i<36;i++){
        float j=float(i);
        float radius=.009+.094*pow(hash(vec2(j,4.)),3.);
        vec2 center=vec2(.84*sin(j*15.41)+.073*sin(j+t*2.),fract(j*.441+t/tau)*1.42-.71);
        if(id==11 && abs(.84*sin(j*15.41))<.39)continue;
        c=bubble(c,(p-center)/radius,1.);
    }
    finish(c);
}
