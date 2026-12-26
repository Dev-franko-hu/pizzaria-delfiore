// Only for isolated tests. No transfer is ever sent.
export function testCnpj(){
 let digits='00000000'+'9999';
 for(const weights of [[5,4,3,2,9,8,7,6,5,4,3,2],[6,5,4,3,2,9,8,7,6,5,4,3,2]]){
  const r=weights.reduce((sum,w,i)=>sum+w*Number(digits[i]),0)%11;
  digits+=r<2?0:11-r;
 }
 return digits;
}
