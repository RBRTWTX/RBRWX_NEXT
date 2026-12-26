import {useEffect,useRef,useState} from 'react';
import {useBroadcast} from '../broadcast';
import {RBRWX_SCENE_CATALOG} from './sceneCatalog';

export function GraphicPackageLibraryButton(){
 const b=useBroadcast(),[open,setOpen]=useState(false),[search,setSearch]=useState(''),ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open)ref.current?.showModal();},[open]);
 const entries=RBRWX_SCENE_CATALOG.filter(s=>s.contentKey.startsWith('graphic.')&&(s.title+' '+s.subtitle).toLowerCase().includes(search.toLowerCase()));
 return <><button className="program-title-launch" onClick={()=>setOpen(true)} aria-haspopup="dialog">GRAPHIC PACKAGES</button>{open&&<dialog ref={ref} className="program-title-dialog" aria-label="Graphic package library" onCancel={e=>{e.preventDefault();setOpen(false);}}><div className="program-title-dialog-inner"><header><div><h2>Graphic package library</h2><small>Standalone 16:9 forecast and information scenes</small></div><button aria-label="Close graphic package library" onClick={()=>setOpen(false)}>×</button></header><div className="program-title-dialog-body"><input aria-label="Search graphic packages" placeholder="Find a graphic package…" value={search} onChange={e=>setSearch(e.target.value)}/><div className="graphic-package-grid">{entries.map(s=><article key={s.id}><div className="graphic-package-preview"><strong>{s.title}</strong><span>{s.category==='FORECAST'?'FORECAST':'GRAPHIC'}</span></div><small>{s.subtitle}</small><div><button onClick={()=>{b.addScene(s.id);setOpen(false);}}>Add to lineup</button><button onClick={()=>{b.takeScene(s.id);setOpen(false);}}>Take now</button></div></article>)}</div>{!entries.length&&<p>No matching graphic packages.</p>}</div><footer><small>Each package has its own responsive layout and Graphic Studio editor.</small><button onClick={()=>setOpen(false)}>Done</button></footer></div></dialog>}</>;
}
