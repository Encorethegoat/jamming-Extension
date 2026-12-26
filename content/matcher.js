window.JAMMER_MATCHER = (() => {
  function normalize(str) {
    if (!str) return "";
    return str
      .toLowerCase()
      .replace(/\([^)]*(official|video|audio|lyric|lyrics|hd|4k|remaster|explicit|clean|visualizer|mv|from\s+[^)]*)[^)]*\)/gi, " ")
      .replace(/\[[^\]]*(official|video|audio|lyric|lyrics|hd|4k|remaster|explicit|clean|visualizer|mv)[^\]]*\]/gi, " ")
      .replace(/\b(feat\.?|ft\.?|featuring)\b/gi, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenize(str) {
    const norm = normalize(str);
    return norm ? norm.split(" ").filter((t) => t.length > 0) : [];
  }

  function tokenSimilarity(a, b) {
    const ta = tokenize(a);
    const tb = tokenize(b);
    if (!ta.length || !tb.length) return 0;

    const setA = new Set(ta);
    const setB = new Set(tb);
    let intersect = 0;
    for (const tok of setA) {
      if (setB.has(tok)) intersect++;
    }

    const union = new Set([...setA, ...setB]).size;
    const jaccard = union ? intersect / union : 0;
    const containment = intersect / Math.min(setA.size, setB.size);
    return 0.52 * jaccard + 0.48 * containment;
  }

  function scoreCandidate(target, candidate) {
    const titleScore = tokenSimilarity(target.title, candidate.title);
    const artistScore = target.artist && candidate.artist
      ? tokenSimilarity(target.artist, candidate.artist)
      : 0.55;

    let durScore = 0.72;
    if (target.duration > 10 && candidate.duration > 10) {
      const diff = Math.abs(target.duration - candidate.duration);
      if (diff <= 5) durScore = 1.0;
      else if (diff <= 12) durScore = 0.78;
      else if (diff <= 25) durScore = 0.45;
      else durScore = 0.1;
    }

    const total = Math.round((titleScore * 0.58 + artistScore * 0.27 + durScore * 0.15) * 100);
    return Math.max(0, Math.min(100, total));
  }

  function rankCandidates(target, candidates) {
    const threshold = (window.JAMMER_CONFIG && window.JAMMER_CONFIG.MATCH_THRESHOLD) || 60;
    const ranked = (candidates || [])
      .map((c) => ({ ...c, score: scoreCandidate(target, c) }))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0] || null;
    const isConfident = Boolean(best && best.score >= threshold);
    return {
      best,
      isConfident,
      top3: ranked.slice(0, 3)
    };
  }

  return { normalize, tokenSimilarity, scoreCandidate, rankCandidates };
})();
