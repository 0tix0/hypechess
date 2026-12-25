// real bullet games -> one row of measurements per player per game
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <cmath>
#include <string>
#include <vector>
#include <algorithm>
using namespace std;
static const char* TCN="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=";
static int IDX[256];
static const int VAL[7]={0,1,3,3,5,9,100}; // pnbrqk
struct B{signed char s[64];int ep;}; // + white - black
static const int KN[8][2]={{1,2},{2,1},{-1,2},{-2,1},{1,-2},{2,-1},{-1,-2},{-2,-1}};
static inline bool on(int x,int y){return (unsigned)x<8&&(unsigned)y<8;}
// least valuable attacker of sq by side c (1/-1); returns square or -1
static int lva(const signed char*s,int sq,int c){
  int x=sq&7,y=sq>>3,best=-1,bv=1000;
  auto t=[&](int q){int v=VAL[abs(s[q])];if(v<bv){bv=v;best=q;}};
  for(int dx=-1;dx<=1;dx+=2){int X=x+dx,Y=y-c;if(on(X,Y)&&s[Y*8+X]==c*1)t(Y*8+X);} if(best>=0)return best;
  for(auto&k:KN){int X=x+k[0],Y=y+k[1];if(on(X,Y)&&s[Y*8+X]==c*2)t(Y*8+X);} if(best>=0)return best;
  for(int dx=-1;dx<=1;dx++)for(int dy=-1;dy<=1;dy++)if(dx||dy){int X=x+dx,Y=y+dy,d=1;while(on(X,Y)){int p=s[Y*8+X];if(p){if(p*c>0){int a=abs(p);if(a==5||(a==3&&dx&&dy)||(a==4&&!(dx&&dy))||(a==6&&d==1))t(Y*8+X);}break;}X+=dx;Y+=dy;d++;}}
  return best;
}
// static exchange: gain for side c capturing on sq (0 if none)
static int see(const signed char*s0,int sq,int c,int*fr=nullptr){
  signed char s[64];memcpy(s,s0,64);int g[32],n=0;int a=lva(s,sq,c);if(a<0||!s[sq])return 0;if(fr)*fr=a;
  int on_=VAL[abs(s[sq])];g[0]=on_;int cur=VAL[abs(s[a])];s[sq]=s[a];s[a]=0;int side=-c;n=1;
  while(n<30){int q=lva(s,sq,side);if(q<0)break;if(cur>=100){/*king captured: previous capture illegal*/ n--; break;} g[n]=cur-g[n-1];cur=VAL[abs(s[q])];s[sq]=s[q];s[q]=0;side=-side;n++;}
  if(n<=0)return 0; while(--n)g[n-1]=-max(-g[n-1],g[n]); return g[0];
}
static int best(const signed char*s,int c,int*sqo=nullptr){int b=0;for(int q=0;q<64;q++)if(s[q]*c<0&&abs(s[q])!=6){int v=see(s,q,c);if(v>b){b=v;if(sqo)*sqo=q;}}return b;}
static bool incheck(const signed char*s,int c){for(int q=0;q<64;q++)if(s[q]==c*6)return lva(s,q,-c)>=0;return false;}
static int mat(const signed char*s){int m=0;for(int q=0;q<64;q++)if(s[q]&&abs(s[q])!=6)m+=(s[q]>0?1:-1)*VAL[abs(s[q])];return m;}

// ---- what a mistake costs: states for the model (mode s), or the cost of every habit per player and game (mode c)
struct Mv{int a,z,pr;};
static void apply(signed char*s,int a,int z,int pr,int c){ if(abs(s[a])==1&&(a&7)!=(z&7)&&!s[z])s[(a&56)|(z&7)]=0; if(abs(s[a])==6&&abs((a&7)-(z&7))==2){int rf=(z&7)==6?(a&56)|7:(a&56),rt=(z&7)==6?z-1:z+1;s[rt]=s[rf];s[rf]=0;} s[z]=pr?c*pr:s[a];s[a]=0; }
// all moves that do not leave the own king in check (no castling, no en passant: enough to see whether something could be saved)
template<class F> static bool moves(const signed char*s,int c,F f){
  for(int q=0;q<64;q++){int p=s[q]*c;if(p<=0)continue;int x=q&7,y=q>>3;auto go=[&](int z,int pr){signed char u[64];memcpy(u,s,64);u[z]=pr?c*pr:u[q];u[q]=0;if(incheck(u,c))return false;return f(q,z,pr,u);};
    if(p==1){int Y=y+c;if(Y<0||Y>7)continue;int pr=(Y==0||Y==7)?5:0;if(!s[Y*8+x]){if(go(Y*8+x,pr))return true;if(y==(c>0?1:6)&&!s[(y+2*c)*8+x]&&go((y+2*c)*8+x,0))return true;}for(int d=-1;d<2;d+=2)if(on(x+d,Y)&&s[Y*8+x+d]*c<0&&go(Y*8+x+d,pr))return true;}
    else if(p==2){for(auto&k:KN){int X=x+k[0],Y=y+k[1];if(on(X,Y)&&s[Y*8+X]*c<=0&&go(Y*8+X,0))return true;}}
    else for(int dx=-1;dx<=1;dx++)for(int dy=-1;dy<=1;dy++)if(dx||dy){bool di=dx&&dy;if((p==3&&!di)||(p==4&&di))continue;int X=x+dx,Y=y+dy;while(on(X,Y)){int o=s[Y*8+X]*c;if(o>0)break;if(go(Y*8+X,0))return true;if(o<0||p==6)break;X+=dx;Y+=dy;}}}
  return false;}
static bool mated(const signed char*s,int c){return incheck(s,c)&&!moves(s,c,[](int,int,int,const signed char*){return true;});}
static int mate1(const signed char*s,int c){int r=-1;moves(s,c,[&](int a,int z,int,const signed char*u){if(incheck(u,-c)&&mated(u,-c)){r=a*64+z;return true;}return false;});return r;}
static const int NM=25,NT=14;static const float TG[NT]={0,.5,1,2,3,4,5,7,9,12,15,20,25,30};static float V_[NM][NT][NT];static bool haveV=false;
static float V(float m,float t,float o,float base){ t=max(0.f,min(30.f,t*30/base));o=max(0.f,min(30.f,o*30/base));m=max(-12.f,min(12.f,m))+12;int i=min(NM-2,(int)m);float fm=m-i;auto g=[](float x,int&k){k=0;while(k<NT-2&&TG[k+1]<=x)k++;return (x-TG[k])/(TG[k+1]-TG[k]);};int a,b;float fa=g(t,a),fb=g(o,b);float r=0;for(int x=0;x<2;x++)for(int y=0;y<2;y++)for(int z=0;z<2;z++)r+=V_[i+x][a+y][b+z]*(x?fm:1-fm)*(y?fa:1-fa)*(z?fb:1-fb);return r;}
enum{INTO,LEFT,OPENED,FREE,TACTIC,MATED,MISSMATE,STALE,RESIGN,TOPEN,TLONG,TWON,TREST,FLAG,NC};
int main(int ac,char**av){
  for(int i=0;i<256;i++)IDX[i]=-1;for(int i=0;TCN[i];i++)if(IDX[(unsigned char)TCN[i]]<0)IDX[(unsigned char)TCN[i]]=i;
  const char*want=av[1];float base=atof(want);bool st=av[2][0]=='s';FILE*O=fopen(av[3],"wb"),*N=ac>5?fopen(av[5],"w"):nullptr;
  if(!st){FILE*f=fopen(av[4],"rb");if(fread(V_,4,NM*NT*NT,f)!=NM*NT*NT)return 1;fclose(f);haveV=true;}
  static char line[1<<20];long games=0;unsigned rs=12345;
  while(fgets(line,sizeof line,stdin)){
    vector<string>v;char*p=line;if(*p!='[')continue;p++;
    while(*p&&v.size()<11){if(*p=='"'){char*q=p+1;while(*q&&*q!='"'){q++;}v.push_back(string(p+1,q));p=q+1;}else{char*q=p;while(*q&&*q!=',')q++;v.push_back(string(p,q));p=q;}if(*p==',')p++;}
    if(v.size()<11||v[8]!=want||v[9]!="1")continue;vector<int>c;if(*p!='[')continue;p++;while(*p&&*p!=']'){c.push_back(strtol(p,&p,10));if(*p==',')p++;}
    const string&t=v[10];int n=t.size()/2;if((int)c.size()!=n||n<12)continue;int wr=atoi(v[3].c_str()),br=atoi(v[4].c_str());if(!st&&abs(wr-br)>250&&ac<=6)continue;
    float sw=v[5]=="win"?1:v[6]=="win"?0:.5;const string&how=v[5]=="win"?v[6]:v[5];
    signed char b[64];memset(b,0,64);{const int R[8]={4,2,3,5,6,3,2,4};for(int i=0;i<8;i++){b[i]=R[i];b[8+i]=1;b[48+i]=-1;b[56+i]=-R[i];}}
    float left[2]={base,base};
    struct S{float mE,t,o;int danger,free,dsq,moved;float used;int into,after,asq,cap,kind;bool chk,was,m1,saw;};vector<S>H[2];bool bad=false;
    for(int i=0;i<n;i++){
      int s=i&1?-1:1,k=i&1,a=IDX[(unsigned char)t[2*i]],z=IDX[(unsigned char)t[2*i+1]],pr=0;if(a<0||z<0){bad=true;break;}
      if(z>63){int d=(z-1)%3-1;static const int PP[4]={5,2,4,3};pr=PP[(z-64)/3>3?0:(z-64)/3];z=a+(a<16?-8:8)+d;}
      if(a>63||z>63||b[a]*s<=0){bad=true;break;}
      S x;x.t=left[k];x.o=left[!k];x.used=max(0.f,left[k]-c[i]/10.f);x.chk=incheck(b,s);int sq=-1,fq=-1;x.free=best(b,s,&fq);x.danger=best(b,-s,&sq);x.dsq=sq;x.mE=mat(b)*s+x.free;x.moved=abs(b[a]);x.cap=b[z]?VAL[abs(b[z])]:0;
      if(st){rs=rs*1103515245+12345;if(i>=8&&(rs>>16)%3==0){float r[7]={x.mE,x.t,x.o,(float)(wr-br)*s,s>0?sw:1-sw,(float)i,(wr+br)/2.f};fwrite(r,4,7,O);}}
      else { x.m1=false; signed char was[64];memcpy(was,b,64); int pcs=0;for(int q=0;q<64;q++){int p=abs(b[q]);if(p>1&&p<6)pcs++;}
        apply(b,a,z,pr,s);int aq=-1;x.after=best(b,-s,&aq);x.asq=aq;x.into=aq==z;x.was=aq>=0&&aq!=z&&was[aq]&&see(was,aq,-s)>=2;x.kind=i/2+1<=8?0:x.mE>=5&&!x.chk?2:1;
        x.saw=false; H[k].push_back(x); left[k]=c[i]/10.f; continue; }
      apply(b,a,z,pr,s);left[k]=c[i]/10.f;
    }
    if(bad)continue;games++;if(st)continue;
    bool matedEnd=how=="checkmated";
    for(int k=0;k<2;k++){ float cst[NC*2];memset(cst,0,sizeof cst);auto&h=H[k];float res=k?1-sw:sw;int m=h.size();if(m<6)continue;
      auto add=[&](int c,float v){cst[c]+=v;cst[NC+c]+=1;};
      for(int i=0;i<m;i++){auto&x=h[i];float t1=x.t-x.used;float dv=V(x.mE,x.t,x.o,base)-V(x.mE,t1,x.o,base);add(x.kind==0?TOPEN:x.used>=base*.06?TLONG:x.kind==2?TWON:TREST,dv);
        if(i+1<m){auto&y=h[i+1];float d=x.mE-y.mE;if(d>=1.5){float cost=V(x.mE,t1,x.o,base)-V(y.mE,t1,x.o,base);if(cost<=0)continue;int cat; if(x.free>=2&&x.cap<x.free-1&&x.after<2)cat=FREE;else if(x.after>=2&&x.into)cat=INTO;else if(x.after>=2&&x.was)cat=LEFT;else if(x.after>=2)cat=OPENED;else if(x.free>=2&&x.cap<x.free-1)cat=FREE;else cat=TACTIC;add(cat,cost);} }
      }
      auto&l=h.back();float t1=max(0.f,l.t-l.used),end=V(l.mE,t1,l.o,base);
      if(res==0){ if(matedEnd)add(MATED,end);else if(how=="resigned"||how=="abandoned")add(RESIGN,end);else if(how=="timeout")add(FLAG,end); } else if(res==.5f&&end>.5)add(STALE,end-.5);
      float o[NC*2+6];memcpy(o,cst,sizeof cst);float*e=o+NC*2;e[0]=k?br:wr;e[1]=k?wr:br;e[2]=res;e[3]=m;e[4]=how=="timeout"?1:how=="checkmated"?2:how=="resigned"?3:how=="abandoned"?4:5;e[5]=(float)(atof(v[7].c_str())-1.79e9);fwrite(o,4,NC*2+6,O);if(N)fprintf(N,"%s\n",v[1+k].c_str()); }
  }
  fprintf(stderr,"%ld games\n",games);
}
