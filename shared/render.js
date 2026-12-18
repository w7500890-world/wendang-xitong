import MarkdownIt from 'markdown-it'
import { footnotesPlugin, buildDocumentModel, routeHash } from './model.js'

export function parseDocument(source, language) {
  const text=(zh,en)=>language==='en'?en:zh
  const parser=new MarkdownIt({html:false,linkify:true,typographer:true}).use(footnotesPlugin,text)
  const validate=parser.validateLink
  parser.validateLink=url=>validate(url)&&(!/^[a-z][\w+.-]*:/i.test(url)||/^(https?:|mailto:)/i.test(url))
  const model=buildDocumentModel(source,parser,text)
  const {environment}=model
  function render(page){
    const area=document.createElement('div')
    area.innerHTML=parser.render(page.markdown,{
      references:{...environment.references},docsFootnotes:new Map(environment.docsFootnotes),docsFootnoteOrder:new Map()
    })
    const heading=area.querySelector('h2')
    if(heading && heading.textContent.trim()===page.title){
      const h1=document.createElement('h1'); h1.append(...heading.childNodes); heading.replaceWith(h1)
    }
    const used=new Set(), toc=[]
    for(const h of area.querySelectorAll('h1,h2,h3')){
      const base=h.textContent.trim().toLowerCase().replace(/[^\w\u3400-\u9fff-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'')||'section'
      let id=base, n=1
      while(used.has(id)) id=base+'-'+(++n)
      used.add(id); h.id=id
      if(h.tagName==='H3'&&!h.closest('.footnotes')) toc.push({id,title:h.textContent})
    }
    for(const link of area.querySelectorAll('a[href]')){
      if(link.hash && link.getAttribute('href').startsWith('#')){
        try {const id=decodeURIComponent(link.hash.slice(1)); if(area.querySelector('#'+CSS.escape(id)))link.href=routeHash(page.id,id)} catch { /* invalid anchor */ }
      } else { link.target='_blank'; link.rel='noopener noreferrer' }
    }
    for(const p of area.querySelectorAll('p')) if(p.textContent.trim()==='[TOC]') {
      const list=document.createElement('ul'); list.className='inline-toc'
      const group=['目录','Contents','Table of Contents'].includes(page.title)
      for(const item of group?page.category.pages.filter(x=>x!==page):toc){
        const li=document.createElement('li'), a=document.createElement('a')
        a.href=group?routeHash(item.id):routeHash(page.id,item.id);a.textContent=item.title;li.append(a);list.append(li)
      }
      p.replaceWith(list)
    }
    for(const li of area.querySelectorAll('li')){
      const node=li.firstChild, match=node?.nodeType===3 && node.textContent.match(/^\s*\[([ xX])\]\s*/)
      if(!match)continue
      node.textContent=node.textContent.slice(match[0].length);li.classList.add('task-item')
      const box=document.createElement('input');box.type='checkbox';box.disabled=true;box.defaultChecked=match[1]!==' '
      box.setAttribute('aria-label',box.defaultChecked?text('已完成','Done'):text('未完成','To do'));li.prepend(box)
    }
    for(const quote of area.querySelectorAll('blockquote')){
      const node=quote.querySelector('p')?.firstChild
      const match=node?.nodeType===3&&node.textContent.match(/^\[!(INFO|NOTE|TIP|WARNING|CAUTION)\]\s*/i)
      if(!match) continue
      const kind=match[1].toLowerCase();node.textContent=node.textContent.slice(match[0].length)
      quote.classList.add('callout-'+kind)
      const label=document.createElement('span');label.className='callout-title'
      label.textContent=text(({info:'说明',note:'说明',tip:'提示',warning:'注意',caution:'警告'})[kind],kind[0].toUpperCase()+kind.slice(1));quote.prepend(label)
    }
    for(const pre of area.querySelectorAll('pre')){
      const frame=document.createElement('div');frame.className='code-frame';pre.before(frame);frame.append(pre)
      const label=document.createElement('span');label.className='code-language'
      label.textContent=pre.querySelector('code')?.className.match(/language-([\w-]+)/)?.[1]||'code'
      const copy=document.createElement('button');copy.className='copy-code';copy.textContent=text('复制','Copy');copy.type='button'
      copy.setAttribute('aria-label',text('复制代码','Copy code'));frame.append(label,copy)
    }
    return {html:area.innerHTML,toc}
  }
  return {...model,render}
}

export async function copyCode(event,language){
  const button=event.target.closest('.copy-code')
  if(!button)return
  const en=language==='en'
  try{await navigator.clipboard.writeText(button.parentElement.querySelector('pre').textContent);button.textContent=en?'Copied':'已复制'}
  catch{button.textContent=en?'Copy failed':'复制失败'}
  setTimeout(()=>button.textContent=en?'Copy':'复制',1400)
}
