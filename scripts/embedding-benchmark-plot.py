"""Render the measured footprint/quality frontier after the benchmark finishes."""
import json,pathlib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'docs/benchmarks/embedding-footprint'
data=json.loads((OUT/'results.json').read_text())
rows=sorted(data['results'],key=lambda r:r['payloadMB'])
colors={'bge':'#245db0','minilm':'#b64b24'}
fig,(ax,forest)=plt.subplots(1,2,figsize=(15,7),gridspec_kw={'width_ratios':[1.25,1]})
frontier=[r for r in rows if r['pareto']]
ax.plot([r['payloadMB'] for r in frontier],[r['ndcg10'] for r in frontier],color='#777777',lw=1,ls='--',zorder=1,label='Size/quality frontier')
offsets={'bge-f16':(6,12),'bge-q8_0':(6,13),'bge-q4_k_m':(7,-18),'bge-iq4_xs':(-9,12),'minilm-f16':(6,-16),'minilm-q8_0':(-5,15),'minilm-q4_k_m':(6,-18),'minilm-iq4_xs':(-8,12),'bge-onnx-f32':(-8,-17),'bge-onnx-int8':(6,-18),'minilm-onnx-f32':(6,-17),'minilm-onnx-int8':(7,10)}
for row in rows:
 marker='s' if row['backend']=='onnx' else 'o'
 ax.scatter(row['payloadMB'],row['ndcg10'],color=colors[row['family']],marker=marker,s=65,zorder=3)
 dx,dy=offsets[row['id']]
 ax.annotate(row['id'],(row['payloadMB'],row['ndcg10']),xytext=(dx,dy),textcoords='offset points',fontsize=8,ha='right' if dx<0 else 'left',arrowprops={'arrowstyle':'-','color':'#aaaaaa','lw':.5})
best=max(r['ndcg10'] for r in rows)
ax.axhspan(best-1,best+.15,color='#81bd8b',alpha=.14,label='Within 1 point of observed best')
ax.set(xlabel='Added model + CPU runtime files (decimal MB)',ylabel='nDCG@10 (0–100)',title='Measured size / ranking-quality tradeoff')
ax.set_xlim(min(r['payloadMB'] for r in rows)-9,max(r['payloadMB'] for r in rows)+15)
ax.set_ylim(min(r['ndcg10'] for r in rows)-.3,best+.35)
ax.grid(alpha=.2);ax.legend(loc='lower right',fontsize=8)
for i,row in enumerate(rows):
 forest.errorbar(row['ndcg10'],i,xerr=[[row['ndcg10']-row['ndcg95Low']],[row['ndcg95High']-row['ndcg10']]],fmt='o',color=colors[row['family']],capsize=3,ms=5)
forest.set_yticks(range(len(rows)),[r['id'] for r in rows]);forest.invert_yaxis()
forest.set(xlabel='nDCG@10 with stratified 95% bootstrap interval',title='Query-sampling uncertainty (200 queries)')
forest.grid(axis='x',alpha=.2)
fig.suptitle('Inferint local English embeddings — 12 measured variants',fontsize=16)
fig.text(.5,.025,'40 queries × 5 reduced BEIR corpora • 3,642 documents / 6,611 passages • Ryzen 7 5800X • 4 CPU threads\nIncremental files exclude existing Electron/Node and OS prerequisites. Scores are retrieval ranking, not answer correctness.',ha='center',fontsize=9,color='#444444')
fig.tight_layout(rect=(.01,.09,.99,.94),w_pad=3)
fig.savefig(OUT/'footprint-quality.png',dpi=160)
fig.savefig(OUT/'footprint-quality.svg')
print(str(OUT/'footprint-quality.png'))
