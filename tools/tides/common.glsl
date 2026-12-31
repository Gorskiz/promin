#version 330
in vec2 uv;
out vec4 frag;
uniform float t;
const int id=TRACK;
const float tau=6.28318530718;
const vec3 white=vec3(1.);
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float band(float d,float w){return 1.-smoothstep(w,w+.002,abs(d));}
float hash(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fbm(vec2 p){
    float n=0.,w=.51;
    for(int i=0;i<6;i++){
        n+=w*noise(p);
        p=rot(.61)*p*2.05+7.;
        w*=.5;
    }
    return n;
}
vec2 orbit(float a){return vec2(cos(a),sin(a));}
float star(vec2 p){
    p=abs(p);
    return .003/(.003+length(p)+90.*p.x*p.y);
}
void finish(vec3 c){
    c*=1.04-.22*dot(uv,uv);
    frag=vec4(c,1.);
}
