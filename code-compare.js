// Local line diff. No network, persistence or dependencies.
export const DIFF_LIMITS = Object.freeze({characters:500000, lines:6000, cells:2000000});
export function compareLines(before, after, {ignoreWhitespace=false}={}) {
  before=String(before??'');after=String(after??'');
  if(before.length>DIFF_LIMITS.characters||after.length>DIFF_LIMITS.characters)throw Error('Each version must be at most 500,000 characters. Compare a smaller section.');
  const split=s=>s===''?[]:s.replace(/\r\n?/g,'\n').split('\n');
  const a=split(before),b=split(after);
  if(a.length>DIFF_LIMITS.lines||b.length>DIFF_LIMITS.lines)throw Error('Each version must be at most 6,000 lines. Compare a smaller section.');
  const key=s=>ignoreWhitespace?s.trim():s;
  const ak=a.map(key),bk=b.map(key),rows=[];
  let i=0,j=0;
  const emit=kind=>{if(kind==='same'){rows.push({kind,oldLine:i+1,newLine:j+1,oldText:a[i],newText:b[j]});i++;j++;}else if(kind==='remove'){rows.push({kind,oldLine:i+1,newLine:null,oldText:a[i],newText:''});i++;}else{rows.push({kind,oldLine:null,newLine:j+1,oldText:'',newText:b[j]});j++;}};
  while(i<a.length&&j<b.length&&ak[i]===bk[j])emit('same');
  let endA=a.length,endB=b.length;
  while(endA>i&&endB>j&&ak[endA-1]===bk[endB-1]){endA--;endB--;}
  const n=endA-i,m=endB-j;
  const coarse=n*m>DIFF_LIMITS.cells;
  if(coarse||!n||!m){while(i<endA)emit('remove');while(j<endB)emit('add');}
  else{
    const width=m+1,dp=new Uint16Array((n+1)*width),startA=i,startB=j;
    for(let x=n-1;x>=0;x--)for(let y=m-1;y>=0;y--){const p=x*width+y;dp[p]=ak[startA+x]===bk[startB+y]?1+dp[p+width+1]:Math.max(dp[p+width],dp[p+1]);}
    while(i<endA&&j<endB){const p=(i-startA)*width+j-startB;if(ak[i]===bk[j])emit('same');else if(dp[p+width]>=dp[p+1])emit('remove');else emit('add');}
    while(i<endA)emit('remove');while(j<endB)emit('add');
  }
  while(i<a.length&&j<b.length)emit('same');
  const added=rows.filter(x=>x.kind==='add').length,removed=rows.filter(x=>x.kind==='remove').length;
  return {rows,added,removed,unchanged:rows.length-added-removed,coarse};
}
