'use strict';
// Coarse-to-fine template matching in window pixels. Only a single IDE reference
// image is used for calibration. Video frames come from the OS window surface.
function locate(screen, phone) {
  const {width:W,height:H,data:src}=screen;
  const {width:w,height:h,data:tpl}=phone;
  let best;
  function sample(step) {
    const pts=[];
    for(let y=step/2;y<h;y+=step) for(let x=step/2;x<w;x+=step) {
      const i=(Math.floor(y)*w+Math.floor(x))*4;
      pts.push({x:x/w,y:y/h,r:tpl[i],g:tpl[i+1],b:tpl[i+2]});
    }
    return pts;
  }
  function search(points,lo,hi,ds,step,region) {
    let winner=Infinity;
    for(let height=lo;height<=hi;height+=ds) {
      const width=Math.round(w*height/h);
      if(width>W || height>H) continue;
      const offsets=points.map(p=>4*(Math.floor(p.y*height)*W+Math.floor(p.x*width)));
      const y0=region?Math.max(0,region.y-region.pad):0;
      const x0=region?Math.max(0,region.x-region.pad):0;
      const y1=Math.min(H-height,region?region.y+region.pad:H);
      const x1=Math.min(W-width,region?region.x+region.pad:W);
      for(let y=y0;y<=y1;y+=step) for(let x=x0;x<=x1;x+=step) {
        const base=4*(y*W+x);
        let diff=0;
        for(let j=0;j<points.length && diff<winner;j++) {
          const i=base+offsets[j], p=points[j];
          diff+=Math.abs(src[i]-p.r)+Math.abs(src[i+1]-p.g)+Math.abs(src[i+2]-p.b);
        }
        if(diff<winner) {
          winner=diff;
          best={x,y,w:width,h:height,error:diff/(points.length*3)};
        }
      }
    }
  }
  const coarse=Math.max(6, Math.round(Math.min(W,H)/110));
  const grid=sample(Math.max(6,Math.floor(Math.min(w,h)/13)));
  const contrast=grid.map(p=>p.r+p.g+p.b);
  if(Math.max(...contrast)-Math.min(...contrast)<90) return null;
  search(grid,Math.max(100,Math.round(h*.3)),Math.min(H,h*3),coarse,coarse);
  if(!best)return null;
  search(sample(Math.max(4,Math.floor(Math.min(w,h)/32))),best.h-2*coarse,best.h+2*coarse,2,2,{...best,pad:coarse*2});
  search(sample(5),best.h-4,best.h+4,1,1,{...best,pad:4});
  if(best.error>19) return null;
  best.w-=best.w%2;
  best.h-=best.h%2;
  return best;
}

async function calibrate(platform, reference) {
  const jimp=require('./automator').loadJimp();
  const phone=await jimp.read(reference);
  const windows=await platform.captureWindows();
  const matches=[];
  for(const win of windows) {
    if(win.minimized || win.width<280 || win.height<280) continue;
    const image=await jimp.read(await platform.captureCommand([win.hwnd]));
    const rect=locate(image.bitmap,phone.bitmap);
    if(rect)matches.push({win,rect});
  }
  if(matches.length!==1)throw Error('无法唯一定位模拟器。请显示手机预览、保持页面稳定并确认 IDE 未最小化。');
  return matches[0];
}
module.exports={locate,calibrate};
