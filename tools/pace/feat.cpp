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
struct Row{ // floats, one per side
  float f[64];
};
int main(int ac,char**av){
  for(int i=0;i<256;i++)IDX[i]=-1;for(int i=0;TCN[i];i++)if(IDX[(unsigned char)TCN[i]]<0)IDX[(unsigned char)TCN[i]]=i;
  const char*want=av[1];double base=atof(want);FILE*O=fopen(av[2],"wb"),*N=fopen(av[3],"w");
  static char line[1<<20];long games=0;
  while(fgets(line,sizeof line,stdin)){
    // ["id","w","b",wr,br,"wres","bres",end,"tc",rated,"tcn",[..]]
    vector<string>v;char*p=line;if(*p!='[')continue;p++;bool bad=false;
    while(*p&&v.size()<11){if(*p=='"'){char*q=p+1;while(*q&&*q!='"'){q++;}v.push_back(string(p+1,q));p=q+1;}else{char*q=p;while(*q&&*q!=',')q++;v.push_back(string(p,q));p=q;}if(*p==',')p++;}
    if(v.size()<11||v[8]!=want||v[9]!="1")continue;
    vector<int>c;if(*p!='[')continue;p++;while(*p&&*p!=']'){c.push_back(strtol(p,&p,10));if(*p==',')p++;}
    const string&t=v[10];int n=t.size()/2;if((int)c.size()!=n||n<8)continue;
    B b;memset(b.s,0,64);{const int R[8]={4,2,3,5,6,3,2,4};for(int i=0;i<8;i++){b.s[i]=R[i];b.s[8+i]=1;b.s[48+i]=-1;b.s[56+i]=-R[i];}}
    float r[2][64];memset(r,0,sizeof r);double B10=base*10;double left[2]={B10,B10};int lastcap=-1,lastTo=-1;int threat[2]={0,0};vector<float>tm[2],rec[2],rep[2];
    int m20[2]={0,0};float maxup[2]={0,0},maxdown[2]={0,0};
    for(int i=0;i<n;i++){
      int s=i&1?-1:1,k=i&1,a=IDX[(unsigned char)t[2*i]],z=IDX[(unsigned char)t[2*i+1]];int pr=0;if(a<0||z<0){bad=true;break;}
      if(z>63){int d=(z-1)%3-1;static const int PP[4]={5,2,4,3};pr=PP[(z-64)/3>3?0:(z-64)/3];z=a+(a<16?-8:8)+d;}
      if(a>63||z>63||b.s[a]*s<=0){bad=true;break;}
      double T=left[k]/10,used=(left[k]-c[i])/10;if(used<0)used=0;double O=left[!k]/10;left[k]=c[i];int mv=i/2+1; // move number
      bool chk=incheck(b.s,s);int before=best(b.s,s),danger=best(b.s,-s); // what is free for me; what is already attacked
      int cap=b.s[z]?VAL[abs(b.s[z])]:0;bool ep=abs(b.s[a])==1&&(a&7)!=(z&7)&&!b.s[z];int seeMine=cap?see(b.s,z,s):0;bool recap=lastcap>=0&&z==lastTo&&cap;int moved=abs(b.s[a]);
      if(ep){b.s[(a&56)|(z&7)]=0;cap=1;}
      if(abs(b.s[a])==6&&abs((a&7)-(z&7))==2){int rf=(z&7)==6?(a&56)|7:(a&56),rt=(z&7)==6?z-1:z+1;b.s[rt]=b.s[rf];b.s[rf]=0;}
      b.s[z]=pr?s*pr:b.s[a];b.s[a]=0;
      int after=best(b.s,-s);bool gives=incheck(b.s,-s); // what I leave free for them
      int bal=mat(b.s)*s;if(bal>maxup[k])maxup[k]=bal;if(-bal>maxdown[k])maxdown[k]=-bal;
      float*f=r[k];
      f[0]++; // moves
      bool pre=used<=0.105;if(mv>2){f[1]++;if(pre)f[2]++;else tm[k].push_back(used);}
      if(mv>2){ if(used>=base*.05){f[3]++;f[4]+=used;} f[5]+=used; } // freezes: a move that takes 1.5s of a 30s game (3s of 60)
      if(recap){f[6]++;f[7]+=used;rec[k].push_back(used);} 
      if(danger>=2&&!recap){f[8]++;f[9]+=used;if(after>=2)f[10]++;} // something of mine is attacked: did I deal with it
      int zone=T>=base/3?0:T>=base/6?1:2; // clock: lots, little, scramble
      if(mv>4){f[11+zone]++;if(after>=3&&after>cap){f[14+zone]++; if(pre)f[17]++; else if(used<.5)f[18]++; else if(used<1)f[19]++; else f[20]++; if(danger>=3)f[21]++;else { int q=-1;best(b.s,-s,&q); if(q==z)f[22]++;else f[23]++; }}
        if(pre)f[24]++;else if(used<.5)f[25]++;else if(used<1)f[26]++;else f[27]++;}
      if(before>=3&&mv>2){f[28]++;f[29]+=used;if(!(cap&&seeMine>=before-1)){ if(!(after==0&&gives))f[30]++; }} // something free of theirs: did I take it
      if(mv==8)f[31]=base-c[i]/10.;if(mv==10)f[32]=c[i]/10.;if(mv==20){f[33]=c[i]/10.;f[34]=bal;f[35]=1;}if(mv==30){f[36]=c[i]/10.;f[37]=bal;f[38]=1;}
      if(mv==20)f[39]=O;if(mv==30)f[40]=O;
      if(zone==2){f[41]++;f[42]+=used;if(pre)f[43]++;} // scramble moves
      if(zone==0&&mv>8){f[44]++;f[45]+=used;}
      if(chk){f[46]++;f[47]+=used;}
      if(gives)f[48]++;
      if(b.s[z]&&bal>=5&&f[49]==0){f[49]=mv;f[50]=c[i]/10.;f[51]=O;}
      if(-bal>=5&&f[52]==0){f[52]=mv;f[53]=c[i]/10.;f[54]=O;}
      lastcap=cap?z:-1;lastTo=z;
    }
    if(bad)continue;games++;
    for(int k=0;k<2;k++){const string&res=v[5+k],&ores=v[6-k];float*f=r[k];auto med=[](vector<float>&x){if(x.empty())return -1.f;nth_element(x.begin(),x.begin()+x.size()/2,x.end());return x[x.size()/2];};
      f[55]=med(tm[k]);f[56]=atof(v[3+k].c_str());f[57]=atof(v[4-k].c_str());f[58]=res=="win"?1:ores=="win"?0:.5;
      const string&how=res=="win"?ores:res;f[59]=how=="timeout"?1:how=="checkmated"?2:how=="resigned"?3:how=="abandoned"?4:how=="timevsinsufficient"?6:5;f[60]=(float)(atof(v[7].c_str())-1.79e9);f[61]=left[k]/10;f[62]=left[!k]/10;f[63]=n;
      fwrite(f,4,64,O);fprintf(N,"%s\n",v[1+k].c_str());}
  }
  fprintf(stderr,"%ld games\n",games);
}
