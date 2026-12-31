// Mirrored solids under moving strip lights.
float shape(vec3 p){
    if(id==4){
        p.xz=rot(p.y*2.8+t*2.)*p.xz;
        p.x=abs(p.x)-.48;
        return min(length(p.xz)-.135,length(vec2(length(p.xz)-.21,p.y-.12*floor(p.y/.12+.5)))-.016)*.45;
    }
    p.xz=rot(t)*p.xz;
    p.yz=rot(.6*sin(t)+.31)*p.yz;
    float a=atan(p.y,p.x);
    float r=length(p.xy);
    if(id==5){
        float k=abs(fract(a/tau*12.+.5)-.5);
        float spike=(.08+.07*sin(6.*a+1.5)) / (.16+3.*k);
        float body=length(p)-.42-spike*exp(-abs(p.z)*12.);
        float cuff=length(vec2(r-.83,p.z+.14*cos(6.*a+t)))-.024;
        return min(.19*body,cuff*.6);
    }
    if(id==6){
        vec2 q=rot(-1.5*a-t)*vec2(r-.72,p.z);
        q.x=abs(q.x)-.31;
        return (.5*length(q)-.095);
    }
    vec2 q=vec2(r-.96,p.z);
    float d=length(q)-.08;
    q=vec2(length(p.xz)-.72,p.y);
    d=min(d,length(q)-.073);
    q=vec2(length(p.zy)-.53,p.x);
    return min(min(d,length(q)-.055),length(p)-.3);
}
vec3 light(vec3 n){
    float y=n.y+.19*sin(5.*n.x+2.*t)+.23*cos(3.*n.z);
    vec3 sky=mix(vec3(.028,.018,.105),vec3(.53,.66,.86),smoothstep(-.17,.17,y));
    sky+=.5*vec3(.29,.36,.6)*exp(-4.*abs(y+.64));
    sky+=white*(1.14*exp(-15.*abs(y-.21))+.75*exp(-40.*abs(y+.32)));
    return sky+white*pow(abs(n.x),16.);
}
void main(){
    vec2 q=uv;
    if(id==4)q=rot(1.08+.21*sin(t))*q;
    vec3 o=vec3(0,0,3.8),d=normalize(vec3(q,-1.28));
    vec3 ink=id==4?vec3(.04,.9,1.):id==5?vec3(1.,.08,.36):id==6?vec3(.42,.28,1.):vec3(.62,1.,.08);
    float r=length(uv),a=atan(uv.y,uv.x);
    vec3 c=ink*(.035+.36*exp(-r*5.));
    vec2 grid=abs(fract(uv*12.+.5)-.5);
    c+=ink*(1.-smoothstep(.01,.025,min(grid.x,grid.y)))*.12;
    float dial=band(r-.389,.001)+band(r-.412,.009)*step(.65,fract(96.*a/tau-t/tau));
    dial+=band(r-.465,.002)*step(.7,sin(5.*a+2.*t));
    vec2 b=abs(uv)-vec2(.65,.312);
    dial+=band(b.y,.003)*step(abs(b.x),.08)*step(.3,fract(143.*b.x+sin(231.*b.x)));
    dial+=band(b.x,.003)*band(b.y+.09,.022)+band(b.y+.09,.003)*band(b.x,.022);
    c+=ink*dial*.83;
    float l=1.8;
    for(int i=0;i<154;i++){
        vec3 p=o+d*l;
        float h=shape(p);
        if(h<.001){
            vec2 e=vec2(.001,0.);
            vec3 n=normalize(vec3(shape(p+e.xyy)-shape(p-e.xyy),shape(p+e.yxy)-shape(p-e.yxy),shape(p+e.yyx)-shape(p-e.yyx)));
            vec3 ref=reflect(d,n);
            c=light(ref);
            c+=ink*(exp(-10.*abs(ref.y+.18))+.9*pow(1.-abs(dot(n,d)),3.));
            if(id==7 && length(p)<.34)c+=ink*(.65+.7*sin(38.*p.y+4.*t));
            break;
        }
        l+=h;
        if(l>6.)break;
    }
    for(int i=0;i<5;i++){
        vec2 center=orbit(float(i)*1.7+t)*(.28+.028*float(i));
        c+=star(uv-center)*(.62+.46*cos(float(i)+t*3.))*vec3(.8,1.,1.2);
    }
    finish(c);
}