import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    kDefaultAccessTokenExpirationIn,
    kDefaultRefreshTokenExpirationIn,
    kDefaultSuccessMessage,
    kUserIdStoreKey,
    kUserRoleStoreKey,
    HandleServerError,
    ErrorType,
    kDefaultAccessTokenExpiration,
    kDefaultRefreshTokenExpiration,
    $Types,
    kDefaultQueryPage,
    kDefaultQueryCount,
    kDefaultSearchQuery,
    kDefaultMaxQueryCount,
    $Enums,
    kDefaultAllQueryPage,
    kNotificationTitle,
    kDefaultMinimumContibutionAmount,
} from "../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    parseDateRangeValue,
    parseEnumList,
    getActiveAdminIds,
    formatKoboToNaira,
    determineRemainingContribution,
} from "../../utilites/index.js";
import bcrypt from "bcrypt";
import humps from "humps";
import { addDays, endOfMonth, startOfMonth } from "date-fns";
import TransactionIDRoute from "./[transactionId]/index.js";
import { auth } from "../../middleware/index.js";

type ArrangeBy = "status" | "created" | "note";

type ArrangeOrder = "asc" | "desc";

const TransactionRoute = express.Router();

TransactionRoute.use(auth());

TransactionRoute.get(
    "/all",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let url = new URL(req.url || String(), `http://${req.headers.host}`);

        let search = url.searchParams.get("search") || kDefaultSearchQuery;

        let page = Number(url.searchParams.get("page") ?? kDefaultQueryPage);
        page = !isNaN(page) ? page : kDefaultQueryPage;

        let count = Number(url.searchParams.get("count") ?? kDefaultQueryCount);
        count = !isNaN(count) ? count : kDefaultQueryCount;
        count = Math.min(Math.max(0, count), kDefaultMaxQueryCount);

        let getAllRecord =
            url.searchParams.get("all") && parseBoolean(req.query.all);

        let from = parseDateRangeValue(String(req.query.from));
        let to = parseDateRangeValue(String(req.query.to), true);
        if (from && to && from > to) {
            from = undefined;
            to = undefined;
        }

        let statuses = Object.values($Enums.TransactionStatus);
        let selectedStatuses = parseEnumList(
            String(req.query.status),
            statuses,
        );

        let searchOrderBy: ArrangeBy = "created";
        if (url.searchParams.has("by")) {
            let searchParamValue = url.searchParams.get("by") || "";
            searchOrderBy = ["status", "created", "note"].includes(
                searchParamValue,
            )
                ? (searchParamValue as ArrangeBy)
                : "created";
        }

        let searchOrder: ArrangeOrder = "desc";
        if (url.searchParams.has("order")) {
            let searchParamValue = url.searchParams.get("order") || "";
            searchOrder = ["asc", "desc"].includes(searchParamValue)
                ? (searchParamValue as ArrangeOrder)
                : "desc";
        }

        let orderBy = {
            [searchOrderBy]: searchOrder,
        };

        let whereClause: Prisma.PaymentTransactionsFindManyArgs["where"] = {
            userId: userId,
            type: $Enums.TransactionType.DEPOSIT,
        };

        if (from || to) {
            whereClause.period = {};
            if (from) whereClause.period.gte = from;
            if (to) whereClause.period.lte = to;
        }

        if (selectedStatuses.length > 0) {
            whereClause.status = { in: selectedStatuses };
        }

        if (search) {
            let matchingStatuses = statuses.filter((status) =>
                status.toLowerCase().includes(search.toLowerCase()),
            );
            whereClause.OR = [
                {
                    note: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
            ];

            if (matchingStatuses.length > 0) {
                whereClause.OR.push({
                    status: { in: matchingStatuses },
                });
            }
        }

        let [totalItems, transactions] = await prismaClient.$transaction([
            prismaClient.paymentTransactions.count({ where: whereClause }),
            prismaClient.paymentTransactions.findMany({
                where: whereClause,
                ...(!getAllRecord && {
                    skip: getSkippedPrismaValue(page, count),
                    take: count,
                }),
                orderBy,
                select: $Types.paymentTransactions,
            }),
        ]);

        let pageData = humps.camelizeKeys(transactions);

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                {
                    page: !getAllRecord ? page : kDefaultAllQueryPage,
                    count: pageData.length,
                    totalPages: !getAllRecord
                        ? Math.ceil(totalItems / count)
                        : kDefaultAllQueryPage,
                    totalItems: totalItems,
                    pageData,
                },
                undefined,
            ),
        );
    }),
);

TransactionRoute.get(
    "/stats",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let period = Number(req.query.period);

        let whereClause: Prisma.PaymentTransactionsAggregateArgs["where"] = {
            userId: userId,
            type: $Enums.TransactionType.DEPOSIT,
        };

        let start = new Date(Date.UTC(period, 0, 1));
        let end = new Date(Date.UTC(period + 1, 0, 1));

        if (period) {
            whereClause.period = {
                gte: start,
                lt: end,
            };
        }

        let [confirmed, pending] = await prismaClient.$transaction([
            prismaClient.paymentTransactions.aggregate({
                where: {
                    ...whereClause,
                    status: $Enums.TransactionStatus.CONFIRMED,
                },
                _sum: {
                    amount: true,
                },
            }),
            prismaClient.paymentTransactions.aggregate({
                where: {
                    ...whereClause,
                    status: $Enums.TransactionStatus.PENDING,
                },
                _sum: {
                    amount: true,
                },
            }),
        ]);

        let confirmedAmount = parseMoneyAmount(confirmed._sum.amount ?? 0n);
        let pendingAmount = parseMoneyAmount(pending._sum.amount ?? 0n);

        let target =
            kDefaultMinimumContibutionAmount * (period === 2026 ? 4n : 12n);

        let stats = {
            total: confirmedAmount,
            stats: {
                confirmed: confirmedAmount ?? 0,
                pending: pendingAmount ?? 0,
                remaining: determineRemainingContribution(
                    period ?? new Date(),
                    confirmedAmount ?? 0n,
                ),
                target: target,
            },
        };

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(stats),
                undefined,
            ),
        );
    }),
);

TransactionRoute.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let now = new Date();

        let body = req.body ?? {};

        if (!body.amount) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.AmountMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }
        if (!body.bankAccountId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.BankAccountIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!body.attachmentUrl) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.AttachementMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!body.period) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentPeriodMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let dues: { id: number } | null;
        if (body.duesTypeId) {
            dues = await prismaClient.dueTypes.findFirst({
                where: {
                    id: body.duesTypeId,
                },
                select: { id: true },
            });

            if (!dues) {
                let { statusCode, message, errorCode } = HandleServerError(
                    ErrorType.DuesNotFound,
                );
                res.status(statusCode).json(
                    sendResponse(false, message, undefined, errorCode),
                );
                return;
            }
        }

        let charge: { id: number } | null;

        if (body.chargeId) {
            charge = await prismaClient.charges.findFirst({
                where: {
                    id: body.chargeId,
                    userId: userId,
                },
                select: { id: true },
            });

            if (!charge) {
                let { statusCode, message, errorCode } = HandleServerError(
                    ErrorType.ChargeNotFound,
                );
                res.status(statusCode).json(
                    sendResponse(false, message, undefined, errorCode),
                );
                return;
            }
        }

        let amount = parseMoneyAmount(body.amount, 0n);
        if (!amount) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.InvalidInput,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let period = startOfMonth(new Date(body.period));
        let start = period;
        let end = endOfMonth(new Date(period));
        let bankAccountId = parseInt(body.bankAccountId);

        let bankAccount = await prismaClient.bankAcconts.findFirst({
            where: {
                id: bankAccountId,
            },
            select: { id: true },
        });

        if (!bankAccount) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.BankAccountNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        // let paymentExist = await prismaClient.paymentTransactions.findFirst({
        //     where: {
        //         userId: userId,
        //         period: {
        //             gte: start,
        //             lte: end,
        //         },
        //     },
        //     select: { id: true, status: true },
        // });

        // if (paymentExist) {
        //     let { statusCode, message, errorCode } = HandleServerError(
        //         ErrorType.PaymentAlreadyExist,
        //     );
        //     res.status(statusCode).json(
        //         sendResponse(false, message, undefined, errorCode),
        //     );
        //     return;
        // }

        let transact = await prismaClient.$transaction(async (tx) => {
            let newPayment = await tx.paymentTransactions.create({
                data: {
                    bankAccountId: bankAccountId,
                    userId: userId,
                    status: $Enums.TransactionStatus.PENDING,
                    type: dues
                        ? $Enums.TransactionType.DUES
                        : charge
                          ? $Enums.TransactionType.FINE_PAYMENT
                          : $Enums.TransactionType.DEPOSIT,
                    amount: amount,
                    chargeId: charge ? charge.id : null,
                    duesTypeId: dues ? dues.id : null,
                    note: body.note,
                    source: $Enums.TransactionSource.User,
                    attachmentUrl: body.attachmentUrl,
                    period: period,
                    depositedAt: body.depositedAt
                        ? new Date(body.depositedAt)
                        : now,
                },
                select: $Types.paymentTransactions,
            });

            let activeAdminIds = await getActiveAdminIds(tx);

            console.log(activeAdminIds);

            for (let adminId of activeAdminIds) {
                await tx.notifications.create({
                    data: {
                        userId: adminId,
                        type: $Enums.NotificationType.Deposit,
                        title: kNotificationTitle.Transaction.DepositMade,
                        body: `A deposit of ${formatKoboToNaira(newPayment.amount)} has been deposited by ${newPayment.depositedBy.fullName}. Click to review the transaction`,
                    },
                });
            }

            return newPayment;
        });

        console.log(transact);

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(transact),
                undefined,
            ),
        );
    }),
);

TransactionRoute.delete(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let body = req.body ?? {};

        body.transactionIds = body.transactionIds ?? [];

        let deleted = await prismaClient.paymentTransactions.deleteMany({
            where: {
                userId: userId,
                id: {
                    in: body.transactionIds,
                },
            },
        });

        console.log(deleted);

        res.status(200).json(
            sendResponse(true, kDefaultSuccessMessage, deleted, undefined),
        );
    }),
);

TransactionRoute.use("/", TransactionIDRoute);

export default TransactionRoute;
