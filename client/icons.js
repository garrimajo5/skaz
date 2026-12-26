// Local, decorative UI symbols. Imported text can never select arbitrary SVG markup.
const SkazIcons=(()=>{
 const shapes={
 "potion": '<path d="M9 3h6v3H9zM10 6v3a6.5 6.5 0 1 0 4 0V6M6 15q3-2 6 0t6 0"/>',
 "quick": '<path d="M16 2 6 13h6l-2 9 11-13h-7zM3 6h5M2 18h4"/>',
 "helmet": '<path d="M4 10a8 8 0 0 1 16 0v8l-6 4v-8l6-4M4 10l6 4v8l-6-4zM4 9l8 2 8-2M12 2v5"/>',
 "people": '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a7 5 0 0 1 14 0v1M16 4.5a4 4 0 0 1 0 7M18 15.5q4 1 4 5"/>',
 "campaign": '<path d="M3 21V4h3v4h4V4h4v4h4V4h3v17H3ZM9 21v-5a3 3 0 0 1 6 0v5"/>',
 "profile": '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>',
 "shield": '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/>',
 "backspace": '<path d="M9 5h12v14H9L2 12zM12 9l6 6M18 9l-6 6"/>',
 "play": "<path d=\"m12 3 9 6v6l-9 6-9-6V9zM3 9l9 6 9-6M12 15v6M12 3v6\"/>",
 "magic": '<path d="m3 18 8-8 3 3-8 8zM8 13l3 3M17 2q.7 4.3 5 5-4.3.7-5 5-.7-4.3-5-5 4.3-.7 5-5ZM5 3v5M2.5 5.5h5M18 16v5m-2.5-2.5h5"/>',
 "bag": '<path d="M9 5a3 3 0 0 1 6 0M4 11a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 21v-7h8v7M9 9h6"/>',
 "volumes": '<path d="M22 3H9a4 4 0 0 0 0 8h13q-2-4 0-8ZM14 19h5q-2-4 0-8H6a4 4 0 0 0 0 8h3M11 7h10M9 15h8M9 15v7l2.5-1.7L14 22v-7"/>',
 "journal": '<path d="M7 3h12v18H7a3 3 0 0 1 0-6h12M7 3a3 3 0 0 0-3 3v12M10 3v8l2.5-2 2.5 2V3"/>',
 "flag": '<path d="M5 22V3h15l-3 6 3 6H5M12 6v3m0 3h.01"/>',
 "map": '<path d="M9 4 3 6v15l6-2 6 2 6-2v-7M9 4v15m6-4v6M20 6c0 3-4 7-4 7s-4-4-4-7a4 4 0 1 1 8 0Z"/><circle cx="16" cy="6" r=".65" fill="currentColor"/>',
 "library": '<path d="M12 7Q8 4 2 5v14q6-1 10 2 4-3 10-2V5q-6-1-10 2v14M5 10l4 1m6 0 4-1"/>',
 "search": "<circle cx=\"10\" cy=\"10\" r=\"6\"/><path d=\"m15 15 6 6\"/>",
 "undo": "<path d=\"m8 3-5 5 5 5M3 8h10a7 7 0 0 1 0 14\"/>",
 "rest": "<path d=\"M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z\"/>",
 "note": "<path d=\"M13 4H4v17h17v-9M16 3l5 5-9 9-5 1 1-5zM14 5l5 5\"/>",
 "settings": "<path d=\"M4 6h16M4 12h16M4 18h16\"/><circle cx=\"9\" cy=\"6\" r=\"2\"/><circle cx=\"16\" cy=\"12\" r=\"2\"/><circle cx=\"8\" cy=\"18\" r=\"2\"/>",
 "focus": "<circle cx=\"12\" cy=\"12\" r=\"7\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"M12 2v3M12 19v3M2 12h3M19 12h3\"/>",
 "mail": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 6 9 7 9-7\"/>",
 "monster": "<path d=\"m5 9-2-6 7 4h4l7-4-2 6v7l-7 5-7-5zM8 12h1M15 12h1M9 17h6\"/>",
 "school-abjuration": "<path d=\"m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6zM8 12l3 3 5-6\"/>",
 "school-conjuration": "<ellipse cx=\"12\" cy=\"16\" rx=\"9\" ry=\"5\"/><path d=\"M12 17V3m-4 4 4-4 4 4M5 9v3M19 9v3\"/>",
 "school-divination": "<path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
 "school-enchantment": "<path d=\"M12 20 3 11C-2 3 9 0 12 7c3-7 14-4 9 4Z\"/>",
 "school-evocation": "<path d=\"m14 2-10 12h7l-1 8 10-12h-7z\"/>",
 "school-illusion": "<path d=\"M5 4h14v16H5zM2 8h6M16 16h6M9 8h6v8H9z\"/>",
 "school-necromancy": "<path d=\"M7 15a8 8 0 1 1 10 0v6H7zM10 18v3M14 18v3\"/><circle cx=\"8.5\" cy=\"10\" r=\"1.5\"/><circle cx=\"15.5\" cy=\"10\" r=\"1.5\"/>",
 "school-transmutation": "<path d=\"M3 7h15l-4-4M21 17H6l4 4M3 11V7M21 13v4\"/>",
 "school-unknown": "<path d=\"m12 2 10 10-10 10L2 12zM9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01\"/>"
};
 shapes["workspace-crest"]='<path opacity=".55" d="M12 .6 23.4 12 12 23.4 .6 12Z"/><path opacity=".32" d="m6.7 11.9 5.3-5.3 5.3 5.3-5.3 5.3z"/>';
 shapes['combat-attack']='<path d="m6 18 2-2m-4 0 4 4m-1-4 8-11 5-2-2 5-10 9"/>';
 shapes['combat-action']='<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>';
 shapes['combat-bonus']='<path d="m12 5 7 13H5Z"/>';
 shapes['combat-reaction']='<path d="m13 3-7 10h5l-1 8 8-11h-5l1-7Z"/>';
 shapes.coin='<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5h-3.75a1.25 1.25 0 0 0 0 2.5h2.5a1.25 1.25 0 0 1 0 2.5H9.5M12 8v1.5m0 5V16"/>';
 shapes.refresh='<path d="M20 7a9 9 0 1 0 1 8M20 2v6h-6"/>';
 shapes.close='<path d="m6 6 12 12M18 6 6 18"/>';
 shapes.more='<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>';
 shapes.edit='<path d="M4 20h4L20 8l-4-4L4 16v4zM14 6l4 4"/>';
 shapes.saved='<path d="m4 12 5 5L20 6"/>';
 shapes.history='<path d="M3 5v5h5M3.5 10a9 9 0 1 1 1.8 8M12 7v5l3 2"/>';
 shapes.compare='<path d="M12 2v20M8 5H3v14h5M16 5h5v14h-5M6 10h2m-2 4h2m8-4h2m-2 4h2"/>';
 shapes.pending='<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>';
 shapes.warning='<path d="m12 2 10 19H2zM12 8v5M12 17h.01"/>';
 shapes.offline='<path d="m3 3 18 18M2 8a17 17 0 0 1 6-3M13 4a17 17 0 0 1 9 4M6 12a11 11 0 0 1 5-2M17 11l1 1M9 16l3-1 3 1M12 20h.01"/>';
 shapes['arrow-left']='<path d="M20 12H4m6-6-6 6 6 6"/>';
 shapes['arrow-right']='<path d="M4 12h16m-6-6 6 6-6 6"/>';
 shapes['arrow-up']='<path d="M12 20V4m-6 6 6-6 6 6"/>';
 shapes['arrow-down']='<path d="M12 4v16m-6-6 6 6 6-6"/>';
 shapes['external']='<path d="M13 4h7v7m0-7-8 8m8 1v7H4V4h7"/>';
 shapes['add']='<path d="M12 5v14M5 12h14"/>';
 shapes['resume']='<path d="m8 4 12 8-12 8z"/>';
 shapes['pause']='<path d="M9 5v14m6-14v14"/>';
 shapes['chevron-down']='<path d="m6 9 6 6 6-6"/>';
 shapes['pin']='<path d="M19 9c0 5-7 11-7 11S5 14 5 9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9" r="2"/>';
 const own=name=>Object.prototype.hasOwnProperty.call(shapes,name);
 function markup(name){return own(name)?'<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="#skaz-icon-'+name+'"/></svg>':'';}
 /** @param {ParentNode} [root] */
 function mount(root=document){for(const node of root.querySelectorAll('[data-ui-icon]:not([data-icon-ready])')){node.setAttribute('data-icon-ready','');node.setAttribute('aria-hidden','true');node.innerHTML=markup(node.getAttribute('data-ui-icon'));}}
 function install(){const holder=document.createElement('div');holder.setAttribute('aria-hidden','true');holder.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;overflow:hidden" focusable="false"><defs>'+Object.entries(shapes).map(([name,body])=>'<symbol id="skaz-icon-'+name+'" viewBox="0 0 24 24">'+body+'</symbol>').join('')+'</defs></svg>';document.body.prepend(holder);mount();let queued=false;new MutationObserver(()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;mount();});}}).observe(document.body,{childList:true,subtree:true});}
 if(typeof document!=='undefined'&&typeof MutationObserver==='function')install();
 return {markup,mount,names:Object.freeze(Object.keys(shapes))};
})();
