import struct, json, numpy as np
def load(fn):
    b=open(fn,'rb').read(); L=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+L]); B=b[20+L+8:]
    def acc(i):
        a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]; dt={5126:np.float32,5123:np.uint16,5125:np.uint32}[a['componentType']]; n={'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]
        arr=np.frombuffer(B,dt,a['count']*n,bv.get('byteOffset',0)+a.get('byteOffset',0)); return arr.reshape(a['count'],n) if n>1 else arr
    p=j['meshes'][0]['primitives'][0]
    P=acc(p['attributes']['POSITION']).copy(); N=acc(p['attributes']['NORMAL']).copy(); T=acc(p['attributes']['TEXCOORD_0']).copy(); I=acc(p['indices']).astype(np.int64).reshape(-1,3)
    bv=j['bufferViews'][j['images'][0]['bufferView']]; jpg=B[bv['byteOffset']:bv['byteOffset']+bv['byteLength']]
    return P,N,T,I,jpg
