const dateTime = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });
const number = new Intl.NumberFormat("id-ID");
const percent = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 1 });

export const formatDateTime = (value: string) => dateTime.format(new Date(value));
export const formatDate = (value: string) => date.format(new Date(value));
export const formatNumber = (value: number) => number.format(value);
export const formatPercent = (value: number) => percent.format(value);
