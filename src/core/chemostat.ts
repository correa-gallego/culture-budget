/**
 * Chemostat steady states.
 *
 * In the framing used by this project, continuous culture is not a separate
 * tool but the limit of serial transfer as the bottleneck becomes vanishing
 * and continuous. The quantity an experimenter sets is the dilution rate D;
 * at steady state the population grows at exactly that rate, so D selects
 * the physiology, and the residual substrate follows from Monod kinetics
 * rather than from the feed.
 *
 * The counter-intuitive consequence, worth surfacing in any interface: the
 * steady-state substrate concentration does not depend on how much
 * substrate you feed. Raising the feed raises the biomass, not the residual
 * substrate. Only the dilution rate moves the residual.
 */

export interface MonodParameters {
  /** Maximum specific growth rate, 1/h. */
  readonly muMaxPerHour: number;
  /** Half-saturation constant, mg/L or mmol/L; the units of `feed`. */
  readonly halfSaturation: number;
  /** Biomass yield on substrate, g dry weight per unit of substrate. */
  readonly yield: number;
}

export interface ChemostatSetpoint {
  /** Dilution rate, 1/h: medium flow divided by culture volume. */
  readonly dilutionRatePerHour: number;
  /** Substrate concentration in the feed, same units as `halfSaturation`. */
  readonly feed: number;
  /** Culture volume, mL. */
  readonly volumeMl?: number;
}

export interface SteadyState {
  readonly dilutionRatePerHour: number;
  /** Specific growth rate at steady state: equal to the dilution rate. */
  readonly growthRatePerHour: number;
  /** Mean residence time, hours. */
  readonly residenceHours: number;
  /**
   * Doublings per day the culture actually sustains. Zero under washout,
   * where nothing is sustained: the dilution rate still demands doublings,
   * which is precisely why the culture cannot keep up, but the population
   * is not achieving them. Recover the demanded figure from the dilution
   * rate if you need it.
   */
  readonly generationsPerDay: number;
  /** Residual substrate; `null` under washout. */
  readonly residualSubstrate: number | null;
  /** Steady-state biomass, g/L; `null` or 0 under washout. */
  readonly biomass: number | null;
  /** Fraction of the feed substrate left unconsumed. */
  readonly substrateUnused: number | null;
  /** The critical dilution rate above which the culture washes out. */
  readonly criticalDilutionRatePerHour: number;
  readonly washout: boolean;
  /** Medium needed per day at this setting, mL. */
  readonly mediumPerDayMl: number | null;
  readonly notes: readonly string[];
}

/**
 * Refuses parameters that have no physical reading.
 *
 * Every one of these must be positive and finite. A zero half-saturation
 * is refused too, and it is the interesting one: it says the organism
 * reaches its maximum rate at any concentration above nothing, which no
 * organism does, and it makes the productivity optimum evaluate 0/0.
 *
 * This lives in a function because `steadyState` checked its inputs and
 * the other two entry points did not, so the same module both refused a
 * negative feed and quietly returned a negative dilution rate for one.
 */
function requirePositive(
  parameters: MonodParameters,
  feed: number,
): void {
  for (const [name, value] of [
    ['muMaxPerHour', parameters.muMaxPerHour],
    ['halfSaturation', parameters.halfSaturation],
    ['yield', parameters.yield],
    ['feed', feed],
  ] as const) {
    if (!(value > 0) || !Number.isFinite(value)) {
      throw new RangeError(`${name} must be a finite positive number.`);
    }
  }
}

export function steadyState(
  parameters: MonodParameters,
  setpoint: ChemostatSetpoint,
): SteadyState {
  const { muMaxPerHour, halfSaturation, yield: yieldCoefficient } = parameters;
  const { dilutionRatePerHour: rate, feed } = setpoint;

  requirePositive(parameters, feed);
  if (!(rate > 0) || !Number.isFinite(rate)) {
    throw new RangeError('dilutionRatePerHour must be a finite positive number.');
  }

  // Washout threshold: the growth rate attainable on the feed itself.
  const critical = (muMaxPerHour * feed) / (halfSaturation + feed);
  const washout = rate >= critical;

  const notes: string[] = [];
  let residual: number | null = null;
  let biomass: number | null = null;

  if (washout) {
    notes.push(
      `The dilution rate of ${rate.toFixed(3)} /h is at or above the ` +
        `critical rate of ${critical.toFixed(3)} /h, so the culture washes ` +
        `out: cells are removed faster than they can divide on this feed.`,
    );
    biomass = 0;
    residual = feed;
  } else {
    // Monod inverted at mu = D.
    residual = (halfSaturation * rate) / (muMaxPerHour - rate);
    biomass = yieldCoefficient * (feed - residual);
    if (residual > feed * 0.1) {
      notes.push(
        `Residual substrate is ${((100 * residual) / feed).toFixed(0)}% of ` +
          `the feed. The culture is approaching washout and the steady ` +
          `state will be sensitive to small changes in flow rate.`,
      );
    }
    notes.push(
      `Steady-state substrate is set by the dilution rate alone. Changing ` +
        `the feed from ${feed} changes the biomass, not the residual.`,
    );
  }

  return Object.freeze({
    dilutionRatePerHour: rate,
    growthRatePerHour: washout ? 0 : rate,
    residenceHours: 1 / rate,
    // Consistent with growthRatePerHour above: both describe what the
    // culture does, not what the pump asks of it.
    generationsPerDay: washout ? 0 : (rate * 24) / Math.LN2,
    residualSubstrate: residual,
    biomass,
    substrateUnused: residual === null ? null : residual / feed,
    criticalDilutionRatePerHour: critical,
    washout,
    mediumPerDayMl:
      setpoint.volumeMl === undefined ? null : rate * setpoint.volumeMl * 24,
    notes: Object.freeze(notes),
  });
}

/**
 * The dilution rate that maximises biomass output per unit time
 * (productivity, D times biomass), as distinct from the rate that maximises
 * standing biomass, which is as low a rate as patience allows.
 */
export function maximumProductivity(
  parameters: MonodParameters,
  feed: number,
): { dilutionRatePerHour: number; productivity: number } {
  requirePositive(parameters, feed);
  const { muMaxPerHour, halfSaturation, yield: yieldCoefficient } = parameters;
  // D* = muMax (1 - sqrt(Ks / (Ks + feed))), the standard result.
  const rate =
    muMaxPerHour * (1 - Math.sqrt(halfSaturation / (halfSaturation + feed)));
  const residual = (halfSaturation * rate) / (muMaxPerHour - rate);
  return {
    dilutionRatePerHour: rate,
    productivity: rate * yieldCoefficient * (feed - residual),
  };
}

/**
 * The dilution rate equivalent to a serial-transfer protocol, matched on
 * generations per unit time. Useful for designing a continuous-culture arm
 * that is comparable to an existing batch regime.
 */
export function equivalentDilutionRate(
  generationsPerCycle: number,
  cycleHours: number,
): number {
  if (!(cycleHours > 0) || !Number.isFinite(cycleHours)) {
    throw new RangeError(`cycleHours must be a finite number > 0; got ${cycleHours}.`);
  }
  // Zero generations is a real protocol, a culture held without growth,
  // so this is the one quantity here that may be zero. Negative is not.
  if (!(generationsPerCycle >= 0) || !Number.isFinite(generationsPerCycle)) {
    throw new RangeError(
      `generationsPerCycle must be a finite number >= 0; got ` +
        `${generationsPerCycle}.`,
    );
  }
  // Generations per hour, converted to a specific growth rate.
  return (generationsPerCycle * Math.LN2) / cycleHours;
}
