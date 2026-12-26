import {
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  BanknotesIcon,
  BoltIcon,
  ShoppingBagIcon,
} from "@heroicons/react/24/outline";
import { useEffect, useState } from "react";
import { getLocalStorageData } from "@/utils/nostr/nostr-helper-functions";
import { Transaction } from "@/utils/types/types";

const Transactions = () => {
  const [history, setHistory] = useState<Transaction[]>([]);

  useEffect(() => {
    // Function to fetch and update transactions
    const fetchAndUpdateTransactions = () => {
      const localData = getLocalStorageData();
      if (localData && localData.history) {
        setHistory(localData.history);
      }
    };
    // Initial fetch
    fetchAndUpdateTransactions();
    // Set up polling with setInterval
    const interval = setInterval(() => {
      fetchAndUpdateTransactions();
    }, 2100); // Polling every 2100 milliseconds (2.1 seconds)
    // Clean up on component unmount
    return () => clearInterval(interval);
  }, []);

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    };
    return `${date.toLocaleDateString("en-US", options)}`;
  };

  return (
    <div className="w-full">
      <div className="max-h-[50vh] overflow-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-primary-green sticky top-0 border-b-2 border-white/20 text-xs text-white uppercase">
            <tr>
              <th scope="col" className="px-6 py-4 font-bold">
                TYPE
              </th>
              <th scope="col" className="px-6 py-4 font-bold">
                AMOUNT
              </th>
              <th scope="col" className="px-6 py-4 font-bold">
                DATE
              </th>
            </tr>
          </thead>
          <tbody>
            {history.length > 0 ? (
              history.map((transaction: Transaction, index) => (
                <tr
                  key={index}
                  className="bg-primary-green hover:bg-primary-green/90 border-b border-white/10 text-white transition-colors"
                >
                  <td className="flex items-center px-6 py-4">
                    {transaction.type === 1 ? (
                      <span
                        aria-hidden="true"
                        className="mr-2 text-lg leading-none"
                      >
                        <ArrowDownTrayIcon
                          data-testid="tx-icon-1"
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                    ) : transaction.type === 2 ? (
                      <span
                        aria-hidden="true"
                        className="mr-2 text-lg leading-none"
                      >
                        <ArrowUpTrayIcon
                          data-testid="tx-icon-2"
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                    ) : transaction.type === 3 ? (
                      <span
                        aria-hidden="true"
                        className="mr-2 text-lg leading-none"
                      >
                        <BanknotesIcon
                          data-testid="tx-icon-3"
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                    ) : transaction.type === 4 ? (
                      <span
                        aria-hidden="true"
                        className="mr-2 text-lg leading-none"
                      >
                        <BoltIcon
                          data-testid="tx-icon-4"
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                    ) : transaction.type === 5 ? (
                      <span
                        aria-hidden="true"
                        className="mr-2 text-lg leading-none"
                      >
                        <ShoppingBagIcon
                          data-testid="tx-icon-5"
                          aria-hidden="true"
                          className="inline h-[1em] w-[1em] align-[-0.125em]"
                        />
                      </span>
                    ) : null}
                  </td>
                  <td className="px-6 py-4">{transaction.amount} sats</td>
                  <td className="px-6 py-4 text-sm">
                    {formatDate(transaction.date)}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="px-6 py-8 text-center text-white/70">
                  No transactions yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default Transactions;
