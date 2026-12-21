import { pathToFileURL } from 'node:url';

export class ReleaseVersion {
  static CENTURY = 2000;
  static WEEK_FACTOR = 100;
  static MAX_MONTH_WEEK = 6;
  static MAX_WEEKDAY = 7;
  static DAY_MS = 86400000;
  static NOT_A_DATE = 'the parts do not name a real date';
  static TWO_DIGITS = /^[0-9]{2}$/;
  static PLAIN_NUMBER = /^[1-9][0-9]*$/;
  static HELP = 'usage: release-version.mjs check|four-part|three-part <version> | from-date <YYYY-MM-DD> [N]';

  /**
   * @param {number} year
   * @param {number} month
   * @param {number} day
   * @param {number} sequence
   */
  constructor(year, month, day, sequence) {
    /** @type {number} */
    this.year = year;
    /** @type {number} */
    this.month = month;
    /** @type {number} */
    this.day = day;
    /** @type {number} */
    this.sequence = sequence;
  }

  /**
   * @param {string} text
   * @returns {ReleaseVersion}
   */
  static parse(text) {
    const [body, sequence] = ReleaseVersion.#splitSuffix(String(text));
    const [year, month, day] = ReleaseVersion.#dateFromParts(text, body.split('.'));
    return new ReleaseVersion(year, month, day, sequence);
  }

  /**
   * @param {string} text
   * @returns {boolean}
   */
  static isValid(text) {
    try {
      ReleaseVersion.parse(text);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @param {number} year
   * @param {number} month
   * @param {number} day
   * @param {number} [sequence]
   * @returns {ReleaseVersion}
   */
  static fromDate(year, month, day, sequence = 0) {
    ReleaseVersion.#checkRealDate(`${year}-${month}-${day}`, year, month, day);
    return new ReleaseVersion(year, month, day, sequence);
  }

  /**
   * @param {ReleaseVersion} left
   * @param {ReleaseVersion} right
   * @returns {number}
   */
  static compare(left, right) {
    const days = ReleaseVersion.#dayNumber(left.year, left.month, left.day) - ReleaseVersion.#dayNumber(right.year, right.month, right.day);
    return Math.sign(days || left.sequence - right.sequence);
  }

  /** @returns {[number, number, number]} */
  date() {
    return [this.year, this.month, this.day];
  }

  /** @returns {string} */
  fourPart() {
    const parts = [this.year % 100, this.month, this.#week(), this.#weekday()];
    return parts.map((value) => String(value).padStart(2, '0')).join('.') + this.#suffix();
  }

  /** @returns {string} */
  threePart() {
    const yearText = String(this.year % 100).padStart(2, '0');
    return `${yearText}.${this.month}.${this.#week() * ReleaseVersion.WEEK_FACTOR + this.#weekday()}${this.#suffix()}`;
  }

  /** @returns {string} */
  toString() {
    return this.fourPart();
  }

  /**
   * @param {string[]} argv
   * @returns {number}
   */
  static main(argv) {
    try {
      process.stdout.write(`${ReleaseVersion.#command(argv)}\n`);
      return 0;
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
  }

  /**
   * @param {string[]} argv
   * @returns {string}
   */
  static #command([name, value, sequence]) {
    const commands = {
      check: () => ReleaseVersion.parse(value).fourPart(),
      'four-part': () => ReleaseVersion.parse(value).fourPart(),
      'three-part': () => ReleaseVersion.parse(value).threePart(),
      'from-date': () => ReleaseVersion.#fromDateText(value, sequence).fourPart(),
    };
    if (!Object.hasOwn(commands, name ?? '')) {
      throw new Error(ReleaseVersion.HELP);
    }
    return commands[name]();
  }

  /**
   * @param {string} text
   * @param {string} [sequence]
   * @returns {ReleaseVersion}
   */
  static #fromDateText(text, sequence) {
    const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text ?? '');
    if (!match) {
      throw new Error(`release version date \`${text}\` must be YYYY-MM-DD`);
    }
    return ReleaseVersion.fromDate(Number(match[1]), Number(match[2]), Number(match[3]), Number(sequence ?? 0));
  }

  /** @returns {number} */
  #weekday() {
    return ReleaseVersion.#weekdayIndex(ReleaseVersion.#dayNumber(this.year, this.month, this.day)) + 1;
  }

  /** @returns {number} */
  #week() {
    const first = ReleaseVersion.#weekdayIndex(ReleaseVersion.#dayNumber(this.year, this.month, 1));
    return Math.floor((this.day + first - 1) / 7) + 1;
  }

  /** @returns {string} */
  #suffix() {
    return this.sequence === 0 ? '' : `-${this.sequence}`;
  }

  /**
   * @param {string} text
   * @param {string} reason
   * @returns {Error}
   */
  static #error(text, reason) {
    return new Error(`release version \`${text}\` is not valid: ${reason}; use YY.MM.WW.DD, YY.MM.WWDD or the old YY.WW.DD, with an optional -N`);
  }

  /**
   * @param {string} text
   * @returns {[string, number]}
   */
  static #splitSuffix(text) {
    const index = text.indexOf('-');
    if (index < 0) {
      return [text, 0];
    }
    return [text.slice(0, index), ReleaseVersion.#sequenceNumber(text, text.slice(index + 1))];
  }

  /**
   * @param {string} text
   * @param {string} suffix
   * @returns {number}
   */
  static #sequenceNumber(text, suffix) {
    if (!ReleaseVersion.PLAIN_NUMBER.test(suffix)) {
      throw ReleaseVersion.#error(text, 'the same-day suffix must be -1, -2 and so on');
    }
    return Number(suffix);
  }

  /**
   * @param {string} text
   * @param {string[]} parts
   * @returns {[number, number, number]}
   */
  static #dateFromParts(text, parts) {
    const shapes = {
      4: () => ReleaseVersion.#fourPartDate(text, parts),
      3: () => (parts[2].length === 2 ? ReleaseVersion.#oldFormDate(text, parts) : ReleaseVersion.#threePartDate(text, parts)),
    };
    const shape = shapes[parts.length];
    if (!shape) {
      throw ReleaseVersion.#error(text, 'it must have three or four parts');
    }
    return shape();
  }

  /**
   * @param {string} text
   * @param {string[]} parts
   * @returns {[number, number, number]}
   */
  static #fourPartDate(text, parts) {
    const [year, month, week, weekday] = parts.map((part) => ReleaseVersion.#twoDigitNumber(text, part));
    return ReleaseVersion.#monthWeekDate(text, ReleaseVersion.CENTURY + year, month, week, weekday);
  }

  /**
   * @param {string} text
   * @param {string[]} parts
   * @returns {[number, number, number]}
   */
  static #threePartDate(text, parts) {
    const year = ReleaseVersion.#twoDigitNumber(text, parts[0]);
    const month = ReleaseVersion.#plainNumber(text, parts[1]);
    const weekDay = ReleaseVersion.#plainNumber(text, parts[2]);
    const week = Math.floor(weekDay / ReleaseVersion.WEEK_FACTOR);
    return ReleaseVersion.#monthWeekDate(text, ReleaseVersion.CENTURY + year, month, week, weekDay % ReleaseVersion.WEEK_FACTOR);
  }

  /**
   * @param {string} text
   * @param {string[]} parts
   * @returns {[number, number, number]}
   */
  static #oldFormDate(text, parts) {
    const [shortYear, week, weekday] = parts.map((part) => ReleaseVersion.#twoDigitNumber(text, part));
    const year = ReleaseVersion.CENTURY + shortYear;
    ReleaseVersion.#checkIsoWeek(text, year, week, weekday);
    const fourth = ReleaseVersion.#dayNumber(year, 1, 4);
    const monday = fourth - ReleaseVersion.#weekdayIndex(fourth);
    return ReleaseVersion.#fromDayNumber(monday + (week - 1) * 7 + weekday - 1);
  }

  /**
   * @param {string} text
   * @param {number} year
   * @param {number} week
   * @param {number} weekday
   */
  static #checkIsoWeek(text, year, week, weekday) {
    const fits = week >= 1 && week <= ReleaseVersion.#isoWeeksInYear(year) && weekday >= 1 && weekday <= ReleaseVersion.MAX_WEEKDAY;
    if (!fits) {
      throw ReleaseVersion.#error(text, 'the old form needs an ISO week the year has and a weekday 01 to 07');
    }
  }

  /**
   * @param {string} text
   * @param {number} year
   * @param {number} month
   * @param {number} week
   * @param {number} weekday
   * @returns {[number, number, number]}
   */
  static #monthWeekDate(text, year, month, week, weekday) {
    ReleaseVersion.#checkMonthWeek(text, month, week, weekday);
    const first = ReleaseVersion.#weekdayIndex(ReleaseVersion.#dayNumber(year, month, 1));
    const day = (week - 1) * 7 + weekday - first;
    ReleaseVersion.#checkRealDate(text, year, month, day);
    return [year, month, day];
  }

  /**
   * @param {string} text
   * @param {number} month
   * @param {number} week
   * @param {number} weekday
   */
  static #checkMonthWeek(text, month, week, weekday) {
    const fits = month >= 1 && month <= 12 && week >= 1 && week <= ReleaseVersion.MAX_MONTH_WEEK && weekday >= 1 && weekday <= ReleaseVersion.MAX_WEEKDAY;
    if (!fits) {
      throw ReleaseVersion.#error(text, 'the month must be 01 to 12, the week 01 to 06 and the weekday 01 to 07');
    }
  }

  /**
   * @param {string} text
   * @param {number} year
   * @param {number} month
   * @param {number} day
   */
  static #checkRealDate(text, year, month, day) {
    const real = Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= ReleaseVersion.#daysInMonth(year, month);
    if (!real) {
      throw ReleaseVersion.#error(text, ReleaseVersion.NOT_A_DATE);
    }
  }

  /**
   * @param {string} text
   * @param {string} part
   * @returns {number}
   */
  static #twoDigitNumber(text, part) {
    if (!ReleaseVersion.TWO_DIGITS.test(part)) {
      throw ReleaseVersion.#error(text, 'each part of this form must be two digits');
    }
    return Number(part);
  }

  /**
   * @param {string} text
   * @param {string} part
   * @returns {number}
   */
  static #plainNumber(text, part) {
    if (!ReleaseVersion.PLAIN_NUMBER.test(part)) {
      throw ReleaseVersion.#error(text, 'the package form uses numbers without leading zeros');
    }
    return Number(part);
  }

  /**
   * @param {number} year
   * @param {number} month
   * @returns {number}
   */
  static #daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /**
   * @param {number} year
   * @returns {number}
   */
  static #isoWeeksInYear(year) {
    const first = ReleaseVersion.#weekdayIndex(ReleaseVersion.#dayNumber(year, 1, 1));
    const leap = ReleaseVersion.#daysInMonth(year, 2) === 29;
    return first === 3 || (leap && first === 2) ? 53 : 52;
  }

  /**
   * @param {number} year
   * @param {number} month
   * @param {number} day
   * @returns {number}
   */
  static #dayNumber(year, month, day) {
    return Math.round(Date.UTC(year, month - 1, day) / ReleaseVersion.DAY_MS);
  }

  /**
   * @param {number} number
   * @returns {[number, number, number]}
   */
  static #fromDayNumber(number) {
    const date = new Date(number * ReleaseVersion.DAY_MS);
    return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
  }

  /**
   * @param {number} number
   * @returns {number}
   */
  static #weekdayIndex(number) {
    return (((number + 3) % 7) + 7) % 7;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = ReleaseVersion.main(process.argv.slice(2));
}
