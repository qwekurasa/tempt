const fs = require('node:fs/promises');
const prefix = 'https://hzlsuh4nr8weuqrm.public.blob.vercel-storage.com/images/';
async function run() {
  const sources = ['data/store/products.json', 'data/store/posts.json'];
  const files = await Promise.all(sources.map(async path => JSON.parse(await fs.readFile(path,'utf8'))));
  const images = new Set();
  for (const item of files.flat()) item.images = item.images.map(url => {
    if (url.startsWith('/store-images/')) return url;
    const name = url.slice(prefix.length);
    if (!url.startsWith(prefix) || !/^[a-z0-9_-]+\.(png|jpe?g|webp|avif)$/i.test(name)) throw Error('Unexpected image path');
    images.add(name);
    return '/store-images/' + name;
  });
  await fs.mkdir('public/store-images',{recursive:true});
  const queue = [...images];
  await Promise.all(Array.from({length:5},async () => {
    while (queue.length) {
      const name = queue.pop();
      for (let attempt=1; attempt<=3; attempt++) {
        try {
          const r = await fetch(prefix+name,{redirect:'error',signal:AbortSignal.timeout(60000)});
          if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw Error(name+' '+r.status);
          const data = Buffer.from(await r.arrayBuffer());
          if (!data.length || data.length >= 100*1024*1024) throw Error(name+' invalid size');
          await fs.writeFile('public/store-images/'+name,data);
          break;
        } catch(e) { if(attempt===3) throw e; }
      }
    }
  }));
  for (const [i,path] of sources.entries()) await fs.writeFile(path,JSON.stringify(files[i],null,2)+'\n');
  console.log('Downloaded', images.size);
}
run().catch(e=>{console.error(e);process.exitCode=1});
