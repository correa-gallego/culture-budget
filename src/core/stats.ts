/**
 * The distribution functions the rest of the project needs, in one place.
 *
 * Three reasons they live here rather than beside their callers.
 *
 * The first is provenance. Each of these is a published algorithm with a
 * citation, and scattering them meant the counting module carried a
 * normal quantile whose only reference was a web page that has since
 * lapsed. Everything here is from the Applied Statistics algorithm series
 * or follows from a definition, and `data/sources.json` says which.
 *
 * The second is that they are now shared. The non-central t distribution
 * is what turns "how many replicates?" into a number, and the normal
 * quantile is what sets the width of a confidence interval; replicate
 * planning and plate counting have nothing else in common.
 *
 * The third is testability. A distribution function has published values
 * to check against, and checking them is the whole of the argument that
 * this file is right. `test/stats.test.ts` pins every function against
 * figures computed elsewhere.
 */

/**
 * Inverse of the standard normal distribution function.
 *
 * Wichura's AS 241 (PPND16), accurate to about 1e-16 across the whole
 * range, which is to say to the last bit a double carries. It replaced a
 * rational approximation good to 1.15e-9 whose write-up was self-published
 * and is no longer online: the accuracy was never the problem, the
 * inability to cite it was.
 */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) {
    throw new RangeError(`Probability must be in (0, 1); got ${p}.`);
  }

  const q = p - 0.5;

  // The central region, where a rational function of q^2 suffices.
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return (
      (q *
        (((((((2.5090809287301226727e3 * r + 3.3430575583588128105e4) * r +
          6.7265770927008700853e4) *
          r +
          4.5921953931549871457e4) *
          r +
          1.3731693765509461125e4) *
          r +
          1.9715909503065514427e3) *
          r +
          1.3314166789178437745e2) *
          r +
          3.387132872796366608e0)) /
      (((((((5.226495278852854561e3 * r + 2.8729085735721942674e4) * r +
        3.930789580009271061e4) *
        r +
        2.1213794301586595867e4) *
        r +
        5.394196021424751118e3) *
        r +
        6.871870074920579083e2) *
        r +
        4.2313330701600911252e1) *
        r +
        1)
    );
  }

  // The tails, in sqrt(-log(min(p, 1-p))), split again at r = 5 so that
  // the far tail keeps its precision.
  let r = q < 0 ? p : 1 - p;
  r = Math.sqrt(-Math.log(r));
  let value: number;
  if (r <= 5) {
    r -= 1.6;
    value =
      (((((((7.7454501427834140764e-4 * r + 0.0227238449892691845833) * r +
        0.24178072517745061177) *
        r +
        1.27045825245236838258) *
        r +
        3.64784832476320460504) *
        r +
        5.7694972214606914055) *
        r +
        4.6303378461565452959) *
        r +
        1.42343711074968357734) /
      (((((((1.05075007164441684324e-9 * r + 5.475938084995344946e-4) * r +
        0.0151986665636164571966) *
        r +
        0.14810397642748007459) *
        r +
        0.68976733498510000455) *
        r +
        1.6763848301838038494) *
        r +
        2.05319162663775882187) *
        r +
        1);
  } else {
    r -= 5;
    value =
      (((((((2.01033439929228813265e-7 * r + 2.71155556874348757815e-5) * r +
        0.00124266094738807843860) *
        r +
        0.026532189526576123093) *
        r +
        0.29656057182850489123) *
        r +
        1.7848265399172913358) *
        r +
        5.4637849111641143699) *
        r +
        6.6579046435011037772) /
      (((((((2.04426310338993978564e-15 * r + 1.4215117583164458887e-7) * r +
        1.8463183175100546818e-5) *
        r +
        7.868691311456132591e-4) *
        r +
        0.0148753612908506148525) *
        r +
        0.13692988092273580531) *
        r +
        0.59983220655588793769) *
        r +
        1);
  }
  return q < 0 ? -value : value;
}

/**
 * The standard normal distribution function.
 *
 * Built on `erfc` below rather than on a rational approximation, so that
 * the whole chain is either a textbook series or a textbook continued
 * fraction and can be checked term by term.
 */
export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

/**
 * The complementary error function.
 *
 * Two classical expansions, each used where it converges:
 *
 * For small argument, the all-positive series
 *   erf(z) = (2/sqrt(pi)) e^{-z^2} sum_{n>=0} 2^n z^{2n+1} / (1.3.5...(2n+1))
 * which is the alternating Taylor series rearranged so that no term is
 * subtracted. The alternating form loses every significant figure by
 * z = 3; this one does not lose any.
 *
 * For large argument, Legendre's continued fraction
 *   erfc(z) = (e^{-z^2}/sqrt(pi)) / (z + (1/2)/(z + 1/(z + (3/2)/(z + ...))))
 * evaluated by Lentz's method.
 *
 * The two are switched at z = 2, where both are comfortable, and the
 * result is checked against published values of erf and of the normal
 * tail in `test/stats.test.ts`.
 */
export function erfc(x: number): number {
  const z = Math.abs(x);
  if (z === 0) return 1;

  let value: number;
  if (z < 2) {
    // Series for erf, then erfc = 1 - erf.
    let term = z;
    let sum = z;
    for (let n = 1; n < 200; n += 1) {
      term *= (2 * z * z) / (2 * n + 1);
      sum += term;
      if (term < Math.abs(sum) * 1e-18) break;
    }
    const erf = ((2 / Math.sqrt(Math.PI)) * Math.exp(-z * z)) * sum;
    value = 1 - erf;
  } else {
    // Continued fraction, by Lentz. a_1 = z, a_{n} = (n-1)/2 for n >= 2,
    // with all b_n = z except b_1 = 0.
    const tiny = 1e-300;
    let f = tiny;
    let c = f;
    let d = 0;
    for (let n = 1; n < 300; n += 1) {
      const a = n === 1 ? 1 : (n - 1) / 2;
      const b = n === 1 ? z : z;
      d = b + a * d;
      if (d === 0) d = tiny;
      c = b + a / c;
      if (c === 0) c = tiny;
      d = 1 / d;
      const delta = c * d;
      f *= delta;
      if (Math.abs(delta - 1) < 1e-17) break;
    }
    value = (Math.exp(-z * z) / Math.sqrt(Math.PI)) * f;
  }

  return x >= 0 ? value : 2 - value;
}

/** ln Gamma(x), by the Lanczos approximation (g = 7, n = 9). */
export function logGamma(x: number): number {
  if (!(x > 0)) {
    throw new RangeError(`logGamma needs a positive argument; got ${x}.`);
  }
  const coefficients = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) {
    // Reflection, so the series is only ever used where it converges well.
    return (
      Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x)
    );
  }
  const z = x - 1;
  let series = coefficients[0];
  for (let i = 1; i < coefficients.length; i += 1) {
    series += coefficients[i] / (z + i);
  }
  const t = z + 7.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (z + 0.5) * Math.log(t) -
    t +
    Math.log(series)
  );
}

/** ln B(a, b). */
export function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

/**
 * The regularised incomplete beta function I_x(a, b), by the continued
 * fraction of Lentz, which is the standard way to get it: the series
 * converges slowly near x = 1, so the fraction is evaluated on whichever
 * side of the symmetry I_x(a,b) = 1 - I_{1-x}(b,a) converges fastest.
 *
 * This is the distribution function of the beta distribution, and
 * therefore of Student's t and of the F, which is why it is here.
 */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    a * Math.log(x) + b * Math.log1p(-x) - logBeta(a, b),
  );
  // The fraction converges for x < (a+1)/(a+b+2); otherwise use the
  // reflection, where it does.
  if (x < (a + 1) / (a + b + 2)) {
    return (front * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  const epsilon = 3e-16;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m += 1) {
    const m2 = 2 * m;
    // Even step.
    let numerator = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + numerator * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + numerator / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    // Odd step.
    numerator = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + numerator * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + numerator / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < epsilon) return h;
  }
  return h;
}

/** Student's t distribution function, P(T <= t) on `df` degrees of freedom. */
export function studentCdf(t: number, df: number): number {
  if (!(df > 0)) throw new RangeError(`df must be positive; got ${df}.`);
  if (t === 0) return 0.5;
  const x = df / (df + t * t);
  const tail = 0.5 * incompleteBeta(x, df / 2, 0.5);
  return t > 0 ? 1 - tail : tail;
}

/**
 * The quantile of Student's t, by bisection on `studentCdf`.
 *
 * Deliberately simple. It is called once per power calculation, so the
 * cost of fifty bisection steps is nothing, and a bracketed bisection
 * cannot diverge the way a Newton step on a flat tail can.
 */
export function studentQuantile(p: number, df: number): number {
  if (!(p > 0 && p < 1)) {
    throw new RangeError(`Probability must be in (0, 1); got ${p}.`);
  }
  if (p === 0.5) return 0;
  // The normal quantile is the df -> infinity limit and always inside the
  // true value in absolute terms, so it makes a sound inner bracket.
  let low = 0;
  let high = Math.max(2, Math.abs(normalQuantile(p)) * 4 + 8);
  const target = p > 0.5 ? p : 1 - p;
  while (studentCdf(high, df) < target) high *= 2;
  for (let i = 0; i < 200 && high - low > 1e-13 * (1 + high); i += 1) {
    const middle = 0.5 * (low + high);
    if (studentCdf(middle, df) < target) low = middle;
    else high = middle;
  }
  const value = 0.5 * (low + high);
  return p > 0.5 ? value : -value;
}

/**
 * The non-central t distribution function, P(T <= t) when the numerator
 * has mean `delta` rather than zero.
 *
 * Lenth's AS 243, which sums the twin series of Guenther. This is the
 * distribution of the t statistic when the null is false, and therefore
 * the thing that makes a power calculation exact rather than approximate:
 * the usual normal-approximation formula is the delta -> large limit of
 * this, and it is optimistic at the replicate counts biology actually
 * uses.
 *
 * The series is truncated when Lenth's own error bound falls below
 * `1e-12`, or after 1000 terms, whichever comes first.
 */
export function noncentralStudentCdf(
  t: number,
  df: number,
  delta: number,
): number {
  if (!(df > 0)) throw new RangeError(`df must be positive; got ${df}.`);

  const negate = t < 0;
  const tt = negate ? -t : t;
  const del = negate ? -delta : delta;

  // Abramowitz & Stegun 26.7.10 once the series would underflow or the
  // degrees of freedom make it pointless.
  if (df > 4e5 || del * del > 1400) {
    const s = 1 / (4 * df);
    const value = normalCdf(
      (tt * (1 - s) - del) / Math.sqrt(1 + tt * tt * 2 * s),
    );
    return negate ? 1 - value : value;
  }

  let tnc = 0;
  if (tt > 0) {
    const xx = tt * tt;
    const rxbBase = df / (xx + df);
    const x = xx / (xx + df);
    const lambda = del * del;
    let p = 0.5 * Math.exp(-0.5 * lambda);
    let q = Math.sqrt(2 / Math.PI) * p * del;
    let s = 0.5 - p;
    if (s < 1e-7) s = -0.5 * Math.expm1(-0.5 * lambda);
    let a = 0.5;
    const b = 0.5 * df;
    const rxb = rxbBase ** b;
    const albeta = logBeta(0.5, b);
    let xodd = incompleteBeta(x, a, b);
    let godd = 2 * rxb * Math.exp(a * Math.log(x) - albeta);
    const bx = b * x;
    let xeven = bx < Number.EPSILON ? bx : 1 - rxb;
    let geven = bx * rxb;
    tnc = p * xodd + q * xeven;

    for (let it = 1; it <= 1000; it += 1) {
      a += 1;
      xodd -= godd;
      xeven -= geven;
      godd *= (x * (a + b - 1)) / a;
      geven *= (x * (a + b - 0.5)) / (a + 0.5);
      p *= lambda / (2 * it);
      q *= lambda / (2 * it + 1);
      s -= p;
      if (s <= 0) break;
      tnc += p * xodd + q * xeven;
      if (Math.abs(2 * s * (xodd - godd)) < 1e-12) break;
    }
  }

  tnc += normalCdf(-del);
  const value = Math.min(1, Math.max(0, tnc));
  return negate ? 1 - value : value;
}

/**
 * The regularized upper incomplete gamma function Q(a, x), and with it
 * the Poisson distribution function, which is the reason it is here.
 *
 *     P(X <= k) = Q(k + 1, lambda)
 *
 * The naive route, summing exp(-lambda) * lambda^i / i!, is exact and
 * fast and silently wrong above lambda = 745, where exp(-lambda)
 * underflows to zero and every probability becomes zero with it. That
 * put a hard ceiling on the upper end of a Poisson confidence interval
 * at 745.13 for every count, so a plate with a thousand colonies was
 * reported with an interval that did not contain its own estimate.
 *
 * This route has no such cliff. The prefactor exp(-x + a ln x - lnGamma(a))
 * is evaluated in logs and stays of order one near the mode, whatever
 * the scale, so the series and the continued fraction are both well
 * behaved into the millions.
 */
export function regularizedGammaQ(a: number, x: number): number {
  if (!(a > 0)) throw new RangeError(`a must be positive; got ${a}.`);
  if (x < 0) throw new RangeError(`x cannot be negative; got ${x}.`);
  if (x === 0) return 1;
  // The series converges fast below the mode, the continued fraction
  // above it; the crossover is the standard x = a + 1.
  return x < a + 1 ? 1 - gammaSeries(a, x) : gammaFraction(a, x);
}

/** The regularized lower incomplete gamma P(a, x). */
export function regularizedGammaP(a: number, x: number): number {
  return 1 - regularizedGammaQ(a, x);
}

/** Series for P(a, x), good for x < a + 1. */
function gammaSeries(a: number, x: number): number {
  const logPrefactor = -x + a * Math.log(x) - logGamma(a);
  let term = 1 / a;
  let sum = term;
  for (let n = 1; n < 10000; n += 1) {
    term *= x / (a + n);
    sum += term;
    if (Math.abs(term) < Math.abs(sum) * 1e-16) break;
  }
  return sum * Math.exp(logPrefactor);
}

/** Continued fraction for Q(a, x), good for x >= a + 1, by Lentz. */
function gammaFraction(a: number, x: number): number {
  const tiny = 1e-300;
  const logPrefactor = -x + a * Math.log(x) - logGamma(a);
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 10000; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(logPrefactor) * h;
}

/** P(X <= k) for a Poisson variable of mean lambda. */
export function poissonCdf(k: number, lambda: number): number {
  if (lambda <= 0) return 1;
  if (k < 0) return 0;
  return regularizedGammaQ(Math.floor(k) + 1, lambda);
}
