import source from './menu-delfiore-2026-12.json' with {type:'json'};
import {read,write,event,tx} from './database.mjs';

export const menuExtras=[["Bebidas - 2 litros","Coca-Cola",18,"2 litros"],["Bebidas - 2 litros","Guaraná Antarctica",15,"2 litros"],["Bebidas - 2 litros","Fanta Laranja ou Uva",15,"2 litros"],["Bebidas - 2 litros","Convenção Guaraná",10,"2 litros"],["Bebidas - 2 litros","Convenção Frutaina",10,"2 litros"],["Bebidas - 2 litros","Suco Del Valle Uva ou Laranja",18,"2 litros"],["Bebidas - lata","Coca-Cola",7,"Lata"],["Bebidas - lata","Guaraná",7,"Lata"],["Bebidas - lata","Suco Del Valle",7,"Lata"],["Sobremesas","Cone de Chocolate",10,""]];
const version='delfiore-cardapio-2026-12-v1';
const backupKey='catalog_backup_'+version;
const tombItem=id=>({id,name:'',desc:'',cat:'',price:0,img:'',options:[],archived:true,deleted:true});
const tombFlavor=()=>['','',0,0,'',true,true];
const tombBorder=()=>['',0,true,true];
export function replaceMenu(previous){
  if(!previous||!['items','savory','sweet','borders'].every(k=>Array.isArray(previous[k])))throw Error('Cardápio anterior inválido; nada foi alterado.');
  // Never reuse positional IDs: persisted carts, favorite IDs and earlier order lines still reference them.
  const catalog={...previous,menuVersion:version,largeOnly:true,
    items:previous.items.map((_,i)=>tombItem(i)),
    savory:previous.savory.map(tombFlavor),sweet:previous.sweet.map(tombFlavor),
    borders:previous.borders.map((_,i)=>i===0?['Sem borda',0]:tombBorder()),
    categories:['Pizzas','Pizzas doces','Esfihas salgadas','Esfihas doces','Combos de esfihas']};
  if(!catalog.borders.length)catalog.borders.push(['Sem borda',0]);
  for(const row of source){
    const {kind,group,code,name,price,desc,img,cat,fixed,custom}=row;
    const p={id:catalog.items.length,name,desc,price,img,cat,group,code,options:[],archived:false};
    if(kind!=='item'){
      const list=kind==='s'?catalog.savory:catalog.sweet;
      Object.assign(p,{type:kind,size:'grande',flavor:list.length});
      list.push([name,desc,price,0,img,false,false,{group,code,custom:!!custom}]);
    }else if(fixed)p.fixed=true;
    catalog.items.push(p);
  }
  // Preserve the drinks and dessert installed before the first import, with fresh IDs.
  for(const [cat,name] of menuExtras){
    const extra=previous.items.find(p=>!p.deleted&&!p.type&&p.cat===cat&&p.name===name);
    if(!extra)continue;
    if(!catalog.categories.includes(cat))catalog.categories.push(cat);
    catalog.items.push({...extra,id:catalog.items.length});
  }
  return catalog;
}
export async function importNewMenu(confirmed){
  if(confirmed!==true)throw Object.assign(Error('Confirme a substituição do cardápio.'),{status:400});
  return tx(async()=>{
    const previous=await read('catalog');
    if(previous?.menuVersion===version || await read(backupKey))throw Object.assign(Error('O cardápio já foi importado. Edite os itens diretamente no painel.'),{status:409});
    const next=replaceMenu(previous);
    // One private backup, same transaction as replacement; no sales/settings are modified.
    await write(backupKey,previous);
    await write('catalog',next);
    await event('cardápio substituído','Novo cardápio Delfiore: 78 pizzas, 51 esfihas, 4 combos. IDs antigos desativados.');
    return next;
  });
}
export const isCustomFlavor=f=>!!f?.[7]?.custom;
export function validCustomIngredients(note){
  const list=String(note).split(',').map(x=>x.trim()).filter(Boolean);
  const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const names=list.map(norm);
  return list.length===5&&new Set(names).size===5&&list.every(x=>x.length>=2&&x.length<=40)&&!names.some(x=>/camarao|file\s*mignon|contra[\s-]*file|bufala/.test(x));
}
