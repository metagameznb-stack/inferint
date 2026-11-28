"""Publication-style size/quality and paired uncertainty figure."""
import json,pathlib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
ROOT=pathlib.Path(__file__).resolve().parents[1];OUT=ROOT/'docs/benchmarks/embedding-footprint/challengers';data=json.loads((OUT/'results.json').read_text());rows=sorted(data['results'],key=lambda r:(r['payloadMB'],r['dimension']))
colors={'bge':'#245db0','leaf':'#c25b21','granite':'#27824b','qwen':'#8148aa'}
fig,(ax,forest)=plt.subplots(1,2,figsize=(15,7),gridspec_kw={'width_ratios':[1.2,1]})
offsets={'bge-q8':(7,10),'leaf-int8':(7,10),'leaf-int8-384':(7,-18),'leaf-fp32':(7,10),'leaf-fp32-384':(7,-17),'granite-int8':(7,12),'granite-fp32':(7,-18),'granite-q8-gguf':(-8,-18),'qwen-q8':(-8,12),'qwen-q8-384':(-8,-18)}
for row in rows:
 family=row['artifact'].split('-')[0];color=colors[family];marker='v' if row['derivedMrlView'] else 'o'
 ax.scatter(row['payloadMB'],row['ndcg10'],marker=marker,s=65,color=color,facecolors='none' if row['derivedMrlView'] else color,zorder=3)
 dx,dy=offsets[row['id']];ax.annotate(row['id'],(row['payloadMB'],row['ndcg10']),xytext=(dx,dy),textcoords='offset points',fontsize=8,ha='right' if dx<0 else 'left',arrowprops={'arrowstyle':'-','lw':.5,'color':'#999999'})
frontier=[row for row in rows if row['pareto']]
ax.plot([r['payloadMB'] for r in frontier],[r['ndcg10'] for r in frontier],color='#777777',ls='--',lw=1,zorder=1)
best=max(r['ndcg10'] for r in rows);ax.axhspan(best-1,best+.15,color='#81bd8b',alpha=.15,label='Within 1 point of observed best')
ax.set_xscale('log');ax.set_xticks([50,65,90,125,230,670],[50,65,90,125,230,670]);ax.minorticks_off();ax.set_xlim(45,850);ax.set_ylim(min(r['ndcg10'] for r in rows)-.5,best+.5);ax.set(xlabel='Added CPU model + runtime files (decimal MB, log scale)',ylabel='nDCG@10 (0–100)',title='Measured artifact size / retrieval quality');ax.grid(alpha=.18);ax.legend(loc='lower right',fontsize=8)
for i,row in enumerate(rows):
 low,high=row['deltaBge95'];delta=row['deltaBgePoints'];forest.errorbar(delta,i,xerr=[[max(0,delta-low)],[max(0,high-delta)]],fmt='o',color=colors[row['artifact'].split('-')[0]],capsize=3,ms=5)
forest.axvline(0,lw=1,color='#777777',ls='--');forest.set_yticks(range(len(rows)),[r['id'] for r in rows]);forest.invert_yaxis();forest.set(xlabel='nDCG@10 difference vs rerun BGE Q8 (95% paired interval)',title='Uncertainty on the same 200 queries');forest.grid(axis='x',alpha=.18)
fig.suptitle('Inferint — expanded local embedding comparison',fontsize=16)
fig.text(.5,.025,'3,642 documents / 6,611 passages • same capped query content and source spans • five reduced BEIR domains\nQwen quality uses a local GPU with 328-vector CPU parity; all deployment timings and payloads are CPU. Hollow triangles: derived MRL-384 views.',ha='center',fontsize=9,color='#444444')
fig.tight_layout(rect=(.01,.09,.99,.94),w_pad=3);fig.savefig(OUT/'footprint-quality.png',dpi=160);fig.savefig(OUT/'footprint-quality.svg');print(str(OUT/'footprint-quality.png'))
