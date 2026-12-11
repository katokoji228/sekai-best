const $=id=>document.getElementById(id);
const fields=["amount","nav","fee","distribution"];
let account="taxable";
const fmt=n=>Math.round(n).toLocaleString("ja-JP")+" 円";
function calculate(){
  const amount=Number($("amount").value),nav=Number($("nav").value),fee=Number($("fee").value),dist=Number($("distribution").value);
  const valid=[amount,nav,fee,dist].every(Number.isFinite)&&amount>0&&nav>0&&fee>=0&&fee<100&&dist>=0;
  if(!valid){["netMonthly","units","gross","tax","net","grossYear","netYear"].forEach(id=>$(id).textContent="入力を確認");return}
  const units=amount*(1-fee/100)/nav*10000;
  const gross=units/10000*dist;
  const tax=account==="taxable"?gross*.20315:0;
  const net=gross-tax;
  $("netMonthly").innerHTML=fmt(net).replace(" 円","")+"<small> 円</small>";
  $("units").textContent=Math.floor(units).toLocaleString("ja-JP")+" 口";
  $("gross").textContent=fmt(gross);$("tax").textContent=fmt(tax);$("net").textContent=fmt(net);
  $("grossYear").textContent=fmt(gross*12);$("netYear").textContent=fmt(net*12);
  $("taxHint").textContent=account==="taxable"?"課税口座：普通分配金に対して税率20.315％で概算。":"NISA口座：分配金に対する税金は0円として試算。";
  save();
}
function save(){const data={account};fields.forEach(id=>data[id]=$(id).value);try{localStorage.setItem("sekaiBestCalc",JSON.stringify(data))}catch(e){}}
function restore(){try{const d=JSON.parse(localStorage.getItem("sekaiBestCalc")||"null");if(d){fields.forEach(id=>{if(d[id]!==undefined)$(id).value=d[id]});account=d.account==="nisa"?"nisa":"taxable"}}catch(e){}}
function syncAccount(){document.querySelectorAll("[data-account]").forEach(b=>b.classList.toggle("active",b.dataset.account===account))}
fields.forEach(id=>$(id).addEventListener("input",calculate));
document.querySelectorAll("[data-dist]").forEach(b=>b.addEventListener("click",()=>{$("distribution").value=b.dataset.dist;calculate()}));
document.querySelectorAll("[data-account]").forEach(b=>b.addEventListener("click",()=>{account=b.dataset.account;syncAccount();calculate()}));
$("reset").addEventListener("click",()=>{ $("amount").value=100000;$("nav").value=8500;$("fee").value=0;$("distribution").value=150;account="taxable";syncAccount();calculate()});
$("share").addEventListener("click",async()=>{const text=`世界のベスト 分配金試算\n買付金額：${fmt(Number($("amount").value))}\n基準価額：${$("nav").value}円\n分配金：${$("distribution").value}円／1万口\n口座：${account==="nisa"?"NISA":"課税"}\n毎月受取額（概算）：${$("net").textContent}`;try{if(navigator.share)await navigator.share({title:"世界のベスト 分配金試算",text});else{await navigator.clipboard.writeText(text);alert("計算結果をコピーしました")}}catch(e){}});
restore();syncAccount();calculate();
if("serviceWorker" in navigator && location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
