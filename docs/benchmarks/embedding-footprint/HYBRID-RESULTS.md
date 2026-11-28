# Exploratory hybrid quality check

Reuses the previous 200 test queries. This is not an independent confirmation or a measurement of the production excerpt-fusion path. See [the fixed recipe](HYBRID-PROTOCOL.md).

| Recipe | nDCG@10 | Recall@10 | Gain vs own dense baseline | Paired 95% interval |
|---|---:|---:|---:|---|
| bm25 | 58.42 | 61.67 | — | — |
| bge-iq4_xs:dense | 71.55 | 73.36 | — | — |
| bge-iq4_xs:hybrid | 67.91 | 70.24 | -3.64 | -6.73 / -0.65 |
| bge-q8_0:dense | 72.26 | 73.63 | — | — |
| bge-q8_0:hybrid | 68.07 | 69.79 | -4.19 | -7.44 / -0.96 |

No additional model weights are used. This does not measure total application RAM, latency, answer grounding or shipping footprint. The app already has hybrid retrieval with different candidate/span handling; do not describe this experiment as a new implemented app feature.

[Complete per-query results](hybrid-results.json).
