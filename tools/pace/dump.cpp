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
static string fen(const signed char*s,int stm,int cr,int ep){string f;static const char*W=".PNBRQK",*L=".pnbrqk";for(int y=7;y>=0;y--){int e=0;for(int x=0;x<8;x++){int p=s[y*8+x];if(!p){e++;continue;}if(e){f+=char('0'+e);e=0;}f+=p>0?W[p]:L[-p];}if(e)f+=char('0'+e);if(y)f+='/';}
 f+=stm>0?" w ":" b ";string c;if(cr&1)c+='K';if(cr&2)c+='Q';if(cr&4)c+='k';if(cr&8)c+='q';f+=c.empty()?"-":c;f+=' ';if(ep>=0){f+=char('a'+(ep&7));f+=char('1'+(ep>>3));}else f+='-';return f;}
static string sq(int q){string r;r+=char('a'+(q&7));r+=char('1'+(q>>3));return r;}
int main(int ac,char**av){
  for(int i=0;i<256;i++)IDX[i]=-1;for(int i=0;TCN[i];i++)if(IDX[(unsigned char)TCN[i]]<0)IDX[(unsigned char)TCN[i]]=i;
  const char*want="30";double base=30;static char line[1<<20];unsigned rs=12345;auto rnd=[&](){rs=rs*1103515245u+12345u;return (rs>>8&0xffff)/65536.;};
  while(fgets(line,sizeof line,stdin)){
    vector<string>v;char*p=line;if(*p!='[')continue;p++;while(*p&&v.size()<11){if(*p=='"'){char*q=p+1;while(*q&&*q!='"')q++;v.push_back(string(p+1,q));p=q+1;}else{char*q=p;while(*q&&*q!=',')q++;v.push_back(string(p,q));p=q;}if(*p==',')p++;}
    if(v.size()<11||v[8]!=want||v[9]!="1")continue;double R=min(atof(v[3].c_str()),atof(v[4].c_str()));if(R<1400||R>2600)continue;
    vector<int>c;if(*p!='[')continue;p++;while(*p&&*p!=']'){c.push_back(strtol(p,&p,10));if(*p==',')p++;}
    const string&t=v[10];int n=t.size()/2;if((int)c.size()!=n||n<24)continue;
    signed char s[64];memset(s,0,64);{const int Q[8]={4,2,3,5,6,3,2,4};for(int i=0;i<8;i++){s[i]=Q[i];s[8+i]=1;s[48+i]=-1;s[56+i]=-Q[i];}}
    int cr=15,ep=-1;double left[2]={300,300};string pf,pu;int plastcap=0;struct Cand{string l;double w;};vector<Cand>mid,ans,won,low;
    for(int i=0;i<n;i++){
      int sd=i&1?-1:1,k=i&1,a=IDX[(unsigned char)t[2*i]],z=IDX[(unsigned char)t[2*i+1]],pr=0;if(a<0||z<0)break;if(z>63){int d=(z-1)%3-1;static const int PP[4]={5,2,4,3};pr=PP[(z-64)/3>3?0:(z-64)/3];z=a+(a<16?-8:8)+d;}
      if(a>63||z>63||s[a]*sd<=0)break;double T=left[k]/10,used=(left[k]-c[i])/10,O=left[!k]/10;int mv=i/2+1;
      bool chk=incheck(s,sd);int danger=best(s,-sd),freeb=best(s,sd),bal=mat(s)*sd;int np=0;for(int q=0;q<64;q++)if(s[q])np++;
      string f=fen(s,sd,cr,ep);char b[400];
      if(i>0&&pu.size()){
        const char*ty=chk?"check":plastcap&&freeb>=1?"take":danger>=3?"threat":0;
        if(mv>=9&&mv<=26&&T>=10&&!chk&&abs(bal)<=2&&!(plastcap)){snprintf(b,400,"mid\t%s\t%s\t%s\t%.1f\t%.1f\t%.1f\t%.0f",pf.c_str(),pu.c_str(),f.c_str(),used,T,O,R);mid.push_back({b,used>=1.5?3.:1.});}
        if(ty&&mv>=6&&mv<=30&&T>=5&&abs(bal)<=4&&used>.105){snprintf(b,400,"ans-%s\t%s\t%s\t%s\t%.1f\t%.1f\t%.1f\t%.0f",ty,pf.c_str(),pu.c_str(),f.c_str(),used,T,O,R);ans.push_back({b,*ty=='c'?2.:1.});}
        bool lost=v[5+k]=="timeout";double lp=2.35*log(max(T,.5))-2.61*log(max(O,.3))+1.05;
        if(lost&&bal>=5&&T>=3&&T<=9&&lp>-.6&&lp<.9&&!chk&&freeb<3&&danger<3){snprintf(b,400,"won\t%s\t%s\t%s\t%.1f\t%.1f\t%.1f\t%.0f",pf.c_str(),pu.c_str(),f.c_str(),used,T,O,R);won.push_back({b,1});}
        if(T>=3.5&&T<=6&&O>=3.5&&O<=6&&fabs(T-O)<1&&abs(bal)<=2&&np>=9&&!chk&&danger<3&&freeb<3){snprintf(b,400,"low\t%s\t%s\t%s\t%.1f\t%.1f\t%.1f\t%.0f",pf.c_str(),pu.c_str(),f.c_str(),used,T,O,R);low.push_back({b,1});}
      }
      left[k]=c[i];plastcap=s[z]?abs(s[z]):0;pf=f;pu=sq(a)+sq(z)+(pr?string(1,".pnbrqk"[pr]):"");
      bool e=abs(s[a])==1&&(a&7)!=(z&7)&&!s[z];if(e){s[(a&56)|(z&7)]=0;plastcap=1;}
      ep=-1;if(abs(s[a])==1&&abs(a-z)==16){int m=(a+z)/2;for(int d=-1;d<=1;d+=2){int x=(z&7)+d;if(x>=0&&x<8&&s[(z&56)|x]==-sd)ep=m;}}
      if(abs(s[a])==6&&abs((a&7)-(z&7))==2){int rf=(z&7)==6?(a&56)|7:(a&56),rt=(z&7)==6?z-1:z+1;s[rt]=s[rf];s[rf]=0;}
      s[z]=pr?sd*pr:s[a];s[a]=0;for(int q:{a,z}){if(q==4)cr&=~3;if(q==60)cr&=~12;if(q==0)cr&=~2;if(q==7)cr&=~1;if(q==56)cr&=~8;if(q==63)cr&=~4;}
    }
    auto one=[&](vector<Cand>&x,double pr){if(x.empty()||rnd()>pr)return;double S=0;for(auto&q:x)S+=q.w;S*=rnd();for(auto&q:x){S-=q.w;if(S<=0){puts(q.l.c_str());return;}}};
    one(mid,.06);one(ans,.12);one(won,.9);one(low,.35);
  }
}
