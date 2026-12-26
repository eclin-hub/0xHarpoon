"""Measure neutrality of the actual Edge screenshots; no image dependencies."""
import json
import struct
import zlib
from pathlib import Path

def neutrality(path):
    d=path.read_bytes()
    w,h,depth,t,_,_,inter=struct.unpack(">IIBBBBB",d[16:29])
    assert depth==8 and t in (2,6) and inter==0, "Unsupported screenshot format"
    p=8
    chunks=[]
    while p<len(d):
        n=struct.unpack(">I",d[p:p+4])[0]
        if d[p+4:p+8]==b"IDAT":
            chunks.append(d[p+8:p+8+n])
        p+=n+12
    bpp=3 if t==2 else 4
    stride=w*bpp
    raw=zlib.decompress(b"".join(chunks))
    prev=bytearray(stride)
    neutral=i=0
    for _ in range(h):
        mode=raw[i]; i+=1
        row=bytearray(raw[i:i+stride]); i+=stride
        for x in range(stride):
            a=row[x-bpp] if x>=bpp else 0
            b=prev[x]
            c=prev[x-bpp] if x>=bpp else 0
            if mode==1: q=a
            elif mode==2: q=b
            elif mode==3: q=(a+b)//2
            elif mode==4:
                pp=a+b-c
                pa,pb,pc=abs(pp-a),abs(pp-b),abs(pp-c)
                q=a if pa<=pb and pa<=pc else b if pb<=pc else c
            else: q=0
            row[x]=(row[x]+q)&255
        for x in range(0,stride,bpp):
            lo=min(row[x:x+3]); hi=max(row[x:x+3])
            neutral+=hi==0 or (hi-lo)/hi<.08
        prev=row
    return round(100*neutral/(w*h),3)
if __name__=="__main__":
    root=Path(__file__).resolve().parents[1]/"docs/ui-refonte/hadal"
    results={name:neutrality(root/name) for name in ["hero-360.png","hero-390.png","hero-1440.png"]}
    print(json.dumps(results,indent=2))
    (root/"neutrality.json").write_text(json.dumps(results,indent=2)+"\n",encoding="utf-8")
    assert min(results.values())>=98, "Monochrome homepage is below 98% neutral pixels"
