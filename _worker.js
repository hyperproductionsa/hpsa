const SITE = "https://hyperproduction.co.za";
const STORES = ["Spotify", "Apple Music", "Traxsource", "Beatport", "YouTube"];
const STORE_KEYS = { Spotify:"Spotify", "Apple Music":"Apple Music", Traxsource:"Traxsource", Beatport:"Beatport", YouTube:"Youtube" };
const STORE_ICONS = { Spotify:"spotify.svg", "Apple Music":"apple-music.svg", Traxsource:"traxsource.svg", Beatport:"beatport.svg", YouTube:"youtube-music.svg" };
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function json(data, status=200) { return Response.json(data,{status,headers:{"Cache-Control":"public, max-age=60, s-maxage=300","X-Content-Type-Options":"nosniff"}}); }
function html(body,status=200) { return new Response(body,{status,headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"public, max-age=60, s-maxage=300","X-Content-Type-Options":"nosniff"}}); }
function parseJSON(value,fallback) { try { const x=JSON.parse(value||""); return x ?? fallback; } catch { return fallback; } }
function mapRelease(row) {
  const stores = parseJSON(row.stores_json,{});
  const tracks = parseJSON(row.tracks_json,[]);
  return {
    cat:row.cat, artist:row.artist||"", title:row.title||"", release_date:row.release_date||"",
    release_type:row.release_type||"", artwork_url:row.artwork_url||("https://cdn.hyperproduction.co.za/artworks/"+encodeURIComponent(row.cat)+".png"),
    release_url:SITE+"/releases/"+encodeURIComponent(row.cat)+"/", upc:row.upc||"",
    main_genre:row.main_genre||"",
    tracks:Array.isArray(tracks)?tracks:[], stores:Object.fromEntries(STORES.map(k=>[k,stores[STORE_KEYS[k]]||stores[k]||""]))
  };
}
async function allReleases(env) {
  const result=await env.DB.prepare("SELECT cat,artist,title,release_date,release_type,artwork_url,upc,main_genre,tracks_json,stores_json FROM releases ORDER BY CAST(SUBSTR(cat,4) AS INTEGER) DESC").all();
  return (result.results||[]).map(mapRelease);
}
async function findRelease(env,cat) {
  const row=await env.DB.prepare("SELECT * FROM releases WHERE UPPER(cat)=? LIMIT 1").bind(cat.toUpperCase()).first();
  return row?mapRelease(row):null;
}
function dateLabel(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||"")) return value||"";
  const [y,m,d]=value.split("-").map(Number);
  return new Date(Date.UTC(y,m-1,d)).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
}
async function releaseSitemap(env) {
  const result=await env.DB.prepare("SELECT cat, artist, title, artwork_url, COALESCE(substr(synced_at,1,10),release_date) AS lastmod FROM releases ORDER BY CAST(SUBSTR(cat,4) AS INTEGER) DESC").all();
  const xmlEsc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
  const urls=[];
  const add=(loc,priority,lastmod="",image=null)=>{
    const modified=/^\d{4}-\d{2}-\d{2}$/.test(lastmod||"")?'<lastmod>'+lastmod+'</lastmod>':"";
    const imageTag=image&&String(image.url||"").toLowerCase().startsWith("https://")
      ?'<image:image><image:loc>'+xmlEsc(image.url)+'</image:loc><image:title>'+xmlEsc(image.title||"")+'</image:title></image:image>'
      :"";
    urls.push('<url><loc>'+xmlEsc(loc)+'</loc>'+modified+'<changefreq>'+(priority==="1.0"?"weekly":"monthly")+'</changefreq><priority>'+priority+'</priority>'+imageTag+'</url>');
  };
  add(SITE+"/","1.0");
  add(SITE+"/about/","0.6");
  add(SITE+"/services/","0.7");
  add(SITE+"/contact/","0.5");
  add(SITE+"/demo-submission/","0.6");
  add(SITE+"/privacy/","0.3");
  add(SITE+"/releases/","1.0");
  for(const row of result.results||[]) {
    const cat=String(row.cat||"");
    if(!/^HYP\d{3,}$/i.test(cat)) continue;
    const releaseUrl=SITE+"/releases/"+encodeURIComponent(cat)+"/";
    const artwork=row.artwork_url||("https://cdn.hyperproduction.co.za/artworks/"+encodeURIComponent(cat)+".png");
    add(releaseUrl,"0.8",row.lastmod,{url:artwork,title:[row.artist,row.title].filter(Boolean).join(" - ")});
  }
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'+urls.join("")+'</urlset>',{headers:{"Content-Type":"application/xml;charset=utf-8","Cache-Control":"public, max-age=300","X-Content-Type-Options":"nosniff"}});
}
function normalizeStoreUrl(store,value) {
  if(store!=="Apple Music") return value;
  try {
    const url=new URL(value);
    if(url.protocol!=="https:"||!["itunes.apple.com","music.apple.com"].includes(url.hostname.toLowerCase())) return value;
    url.hostname="music.apple.com";
    url.pathname=url.pathname.replace(/^\/[a-z]{2}(?=\/|$)/i,"/za");
    return url.toString();
  } catch { return value; }
}
function releasePage(r) {
  const title=r.title+" | Hyper Production (SA)";
  const description=(r.artist+" - "+r.title+". "+r.tracks.length+" track"+(r.tracks.length===1?"":"s")+". Released "+dateLabel(r.release_date)+" on Hyper Production (SA).").trim();
  const image=r.artwork_url;
  const tracks=r.tracks.map((t,i)=>'<li class="release-track"><span class="track-number">'+String(t.track_number||i+1).padStart(2,"0")+' </span><span><span class="track-name">'+esc(t.title||r.title)+(t.mix?' ('+esc(t.mix)+')':'')+'</span><span class="track-mix">'+esc(t.artist||r.artist)+'</span></span><span class="track-mark" aria-hidden="true">♪</span></li>').join("");
  const links=STORES.filter(k=>r.stores[k]&&/^https:\/\//i.test(r.stores[k])).map(k=>'<a class="store-link" style="--store-icon:url(\'/logo/dsp-icons/'+STORE_ICONS[k]+'\')" href="'+esc(normalizeStoreUrl(k,r.stores[k]))+'" target="_blank" rel="noopener noreferrer" aria-label="Listen on '+esc(k)+'"><span class="store-icon" aria-hidden="true"></span></a>').join("");
  const schema={"@context":"https://schema.org","@type":"MusicRelease","name":r.title,"byArtist":{"@type":"MusicGroup","name":r.artist},"catalogNumber":r.cat,"description":description,"image":image,"url":SITE+"/releases/"+r.cat+"/","datePublished":r.release_date,"recordLabel":{"@type":"Organization","name":"Hyper Production (SA)","url":SITE+"/"},"track":r.tracks.map(t=>({"@type":"MusicRecording","name":t.title||r.title,"byArtist":{"@type":"MusicGroup","name":t.artist||r.artist},"isrcCode":t.isrc||undefined}))};
  const sameAs=STORES.filter(k=>r.stores[k]&&/^https:\/\//i.test(r.stores[k])).map(k=>normalizeStoreUrl(k,r.stores[k]));
  if(sameAs.length) schema.sameAs=sameAs;
  const schemaText=JSON.stringify(schema).replace(/</g,"\\u003c");
  const sample='<audio id="release-preview" preload="none" src="https://cdn.hyperproduction.co.za/samples/'+encodeURIComponent(r.cat)+'.m4a"></audio><button class="preview-button" id="preview-toggle" type="button" aria-label="Play audio preview" aria-pressed="false"><svg class="play-symbol" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.8c0-.8.9-1.3 1.6-.9l10 6.2a1.1 1.1 0 0 1 0 1.8l-10 6.2c-.7.4-1.6-.1-1.6-.9V5.8Z"/></svg><svg class="pause-symbol" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></button>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><link rel="canonical" href="'+SITE+'/releases/'+esc(r.cat)+'/"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:image" content="'+esc(image)+'"><meta property="og:url" content="'+SITE+'/releases/'+esc(r.cat)+'/"><meta property="og:type" content="music.song"><meta property="og:site_name" content="Hyper Production (SA)"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+esc(title)+'"><meta name="twitter:description" content="'+esc(description)+'"><meta name="twitter:image" content="'+esc(image)+'"><script type="application/ld+json">'+schemaText+'</script><link rel="stylesheet" href="/css/style.css"><link rel="icon" href="https://hyperproduction.co.za/logo/site-icon.png" type="image/png"></head><body class="release-page"><header id="my-sticky-header"><a href="/" title="Home"><img src="https://hyperproduction.co.za/logo/HPSA-gold.png" alt="Hyper Production (SA) – Home"></a></header><main class="release-shell"><div class="release-layout"><section class="release-visual" aria-label="Release artwork and audio preview"><div class="release-art-frame"><img class="release-art" src="'+esc(image)+'" onerror="this.src=\'https://hyperproduction.co.za/placeholder.png\'" alt="'+esc(r.artist+" - "+r.title+" artwork")+'">'+sample+'</div>'+(links?'<p class="store-heading">Available on</p><nav class="release-stores" aria-label="Listen and buy">'+links+'</nav>':'<p class="store-heading">Store links will appear here when available.</p>')+'</section><section class="release-copy" aria-labelledby="release-title"><h1 id="release-title">'+esc(r.title)+'</h1><p class="release-artists"><strong>'+esc(r.artist)+'</strong></p><div class="release-facts" aria-label="Release details"><div class="release-fact"><span class="release-fact-label">Catalogue</span><span class="release-fact-value">'+esc(r.cat)+'</span></div><div class="release-fact"><span class="release-fact-label">Release date</span><span class="release-fact-value"><time datetime="'+esc(r.release_date)+'">'+esc(dateLabel(r.release_date))+'</time></span></div><div class="release-fact"><span class="release-fact-label">Format</span><span class="release-fact-value"> '+(/album/i.test(r.release_type||"")?"Album":/\bep\b/i.test(r.release_type||"")?"EP":"Single")+'</span></div></div><div class="track-section"><div class="track-heading"><span>Tracklist</span><span class="track-count">'+String(r.tracks.length).padStart(2,"0")+' tracks</span></div><ol class="release-tracklist">'+(tracks||'<li class="release-track"><span class="track-number">01</span><span><span class="track-name">'+esc(r.title)+'</span><span class="track-mix">'+esc(r.artist)+'</span></span><span class="track-mark" aria-hidden="true">♪</span></li>')+'</ol></div></section></div></main><footer id="my-sticky-footer"><div class="footer-inner"><p class="copyright">&copy; '+new Date().getFullYear()+' <strong>Hyper Production (SA)</strong>. All Rights Reserved.</p><div class="social-icons"><a href="https://facebook.com/hyperproductionsa" target="_blank" rel="noopener noreferrer" title="Facebook"><img src="https://hyperproduction.co.za/logo/facebook.png" alt="Facebook"></a><a href="https://instagram.com/hyperprosa" target="_blank" rel="noopener noreferrer" title="Instagram"><img src="https://hyperproduction.co.za/logo/instagram.png" alt="Instagram"></a><a href="https://www.youtube.com/@hyperproductionsa" target="_blank" rel="noopener noreferrer" title="YouTube"><img src="https://hyperproduction.co.za/logo/youtube.png" alt="YouTube"></a></div></div></footer><script>(()=>{const audio=document.getElementById("release-preview"),button=document.getElementById("preview-toggle");const setPlaying=playing=>{button.classList.toggle("is-playing",playing);button.setAttribute("aria-pressed",String(playing));button.setAttribute("aria-label",playing?"Pause audio preview":"Play audio preview")};button.addEventListener("click",async()=>{if(audio.paused){try{await audio.play()}catch{setPlaying(false)}}else audio.pause()});["play","pause","ended","error"].forEach(event=>audio.addEventListener(event,()=>setPlaying(event==="play")))})();</script></body></html>';
}
async function releaseCatalogFallback(request,env) {
  const asset=await env.ASSETS.fetch(request);
  if(!asset.ok) return asset;
  if(request.method==="HEAD") return asset;
  const releases=(await allReleases(env)).filter(r=>/^HYP\\d{3,}$/i.test(r.cat));
  const links=releases.map(r=>{
    const label=[r.artist,r.title].filter(Boolean).join(" - ")||r.cat;
    return '<li><a href="/releases/'+encodeURIComponent(r.cat)+'/">'+esc(label)+' ('+esc(r.cat)+')</a></li>';
  }).join("");
  const fallback='<div class="nojs-message"><p>Browse the release catalogue:</p><ul class="nojs-release-list">'+links+'</ul></div>';
  const source=await asset.text();
  const updated=source.replace(/<div class="nojs-message">[\\s\\S]*?<\\/div>/,fallback);
  if(updated===source) {
    console.error("Release catalogue fallback container was not found");
    return asset;
  }
  const headers=new Headers(asset.headers);
  headers.set("Content-Type","text/html;charset=utf-8");
  headers.set("Cache-Control","public, max-age=60, s-maxage=300");
  return new Response(request.method==="HEAD"?null:updated,{status:asset.status,statusText:asset.statusText,headers});
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(request.method!=="GET"&&request.method!=="HEAD") return new Response("Method Not Allowed",{status:405,headers:{Allow:"GET, HEAD"}});
    if(!env.DB) return new Response("Release database binding is not configured.",{status:503});
    if(url.pathname==="/releases/sitemap.xml") { try { return await releaseSitemap(env); } catch(error) { console.error("D1 sitemap query failed",error); return new Response("Sitemap unavailable",{status:503}); } }
    if(url.pathname==="/releases/"||url.pathname==="/releases") { try { return await releaseCatalogFallback(request,env); } catch(error) { console.error("D1 release catalogue fallback failed",error); return new Response("Release catalogue unavailable",{status:503}); } }
    if(url.pathname==="/api/releases"||url.pathname==="/api/releases/") {
      try { return json(await allReleases(env)); } catch(error) { console.error("D1 release catalogue query failed",error); return json({error:"Release catalogue unavailable"},503); }
    }
    const match=url.pathname.match(/^\/api\/releases\/(HYP\d{3,})\/?$/i);
    if(match) {
      try { const release=await findRelease(env,match[1]); return release?json(release):json({error:"Release not found"},404); }
      catch(error) { console.error("D1 release query failed",error); return json({error:"Release unavailable"},503); }
    }
    const pageMatch=url.pathname.match(/^\/releases\/(HYP\d{3,})(?:\.html)?\/?$/i);
    if(pageMatch) {
      try { const release=await findRelease(env,pageMatch[1]); return release?html(releasePage(release)):new Response("Release not found",{status:404}); }
      catch(error) { console.error("D1 release page failed",error); return new Response("Release page unavailable",{status:503}); }
    }
    const legacy=url.pathname.match(/^\/releases\/hyp(\d{3,})\.html$/i);
    if(legacy) return Response.redirect(SITE+"/releases/HYP"+legacy[1]+"/"+url.search,301);
    return env.ASSETS.fetch(request);
  }
};