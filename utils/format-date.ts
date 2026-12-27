// The one way the web app writes dates: "Jan 4, 2027" and "Jan 4, 2027, 3:15 PM".

const DATE: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
};

export function formatDate(value: number | string | Date): string {
  return new Date(value).toLocaleDateString("en-US", DATE);
}

export function formatDateTime(value: number | string | Date): string {
  return new Date(value).toLocaleString("en-US", {
    ...DATE,
    hour: "numeric",
    minute: "2-digit",
  });
}
