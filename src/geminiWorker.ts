// Web Worker: calcula el ranking Gemini (RandomForest) fuera del hilo de la interfaz.
// Misma lógica que geminiBuildMatrices / geminiFutureFeatures / geminiTrainAndRank de App.tsx:
// 112 features (retardo + frecuencias rodantes 5/10/20), ventana de entrenamiento de 300,
// 28 bosques binarios con maxDepth 5, maxFeatures 10, bootstrap y seed 42.
import { RandomForestClassifier } from 'ml-random-forest';

const WINDOWS = [5, 10, 20];

function buildMatrices(wins: number[][]): { X: number[][]; y: number[][] } {
    const N = wins.length;
    const y: number[][] = wins.map(w => {
        const row = new Array(28).fill(0);
        w.forEach(n => { if (n >= 1 && n <= 28) row[n - 1] = 1; });
        return row;
    });
    const X: number[][] = [];
    for (let t = 0; t < N; t++) {
        if (t < 25) { X.push(new Array(28 * (1 + WINDOWS.length)).fill(0)); continue; }
        const feats: number[] = [];
        for (let n = 0; n < 28; n++) {
            let last = -1;
            for (let i = t - 1; i >= 0; i--) { if (y[i][n] === 1) { last = i; break; } }
            feats.push(last >= 0 ? (t - 1 - last) : t);
        }
        for (const w of WINDOWS) {
            for (let n = 0; n < 28; n++) {
                let s = 0;
                for (let i = t - w; i < t; i++) s += y[i][n];
                feats.push(s / w);
            }
        }
        X.push(feats);
    }
    return { X, y };
}

function futureFeatures(y: number[][]): number[] {
    const N = y.length;
    const feats: number[] = [];
    for (let n = 0; n < 28; n++) {
        let last = -1;
        for (let i = N - 1; i >= 0; i--) { if (y[i][n] === 1) { last = i; break; } }
        feats.push(last >= 0 ? (N - 1 - last) : N);
    }
    for (const w of WINDOWS) {
        for (let n = 0; n < 28; n++) {
            let s = 0;
            for (let i = N - w; i < N; i++) s += y[i][n];
            feats.push(s / w);
        }
    }
    return feats;
}

function rank(wins: number[][], nEstimators: number): number[] {
    const { X, y } = buildMatrices(wins);
    const Xrow = futureFeatures(y);
    const N = y.length;
    const startTrain = Math.max(25, N - 300);
    const Xtrain = X.slice(startTrain, N);
    const probs: number[] = [];
    for (let b = 0; b < 28; b++) {
        const ytrain = Xtrain.map((_, i) => y[startTrain + i][b]);
        const clf = new RandomForestClassifier({
            nEstimators,
            maxFeatures: 10,
            replacement: true,
            useSampleBagging: true,
            seed: 42,
            noOOB: true,
            treeOptions: { maxDepth: 5 },
        } as any);
        clf.train(Xtrain, ytrain);
        const p = (clf as any).predictProbability([Xrow], 1);
        probs.push(Array.isArray(p) ? p[0] : p);
    }
    return probs.map((p, i) => ({ num: i + 1, prob: p })).sort((a, b) => b.prob - a.prob).map(r => r.num);
}

const ctx: any = self;
ctx.onmessage = (e: MessageEvent) => {
    const { id, wins, nEstimators } = e.data as { id: number; wins: number[][]; nEstimators: number };
    try {
        ctx.postMessage({ id, nums: rank(wins, nEstimators || 100) });
    } catch (err: any) {
        ctx.postMessage({ id, error: String(err?.message ?? err) });
    }
};
