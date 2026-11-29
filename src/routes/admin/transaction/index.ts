import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    kDefaultSuccessMessage,
    kUserIdStoreKey,
    kUserRoleStoreKey,
    HandleServerError,
    ErrorType,
    $Types,
    kDefaultQueryPage,
    kDefaultQueryCount,
    kDefaultSearchQuery,
    kDefaultMaxQueryCount,
    $Enums,
    kDefaultAllQueryPage,
    kDefaultMinimumContibutionAmount,
} from "../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    parseDateRangeValue,
    parseEnumList,
} from "../../../utilites/index.js";
import humps from "humps";
import { addDays, endOfMonth, startOfMonth } from "date-fns";

import AdminTransactionIDRoute from "./[transactionId]/index.js";

const AdminTransactionRoute = express.Router();

type ArrangeBy = "status" | "note" | "created";

type ArrangeOrder = "asc" | "desc";

type QueryOrderByObject = Partial<Record<ArrangeBy, ArrangeOrder>>;

AdminTransactionRoute.get(
    "/all",
    asyncHandler(async (req: Request, res: Response) => {
        let url = new URL(req.url || String(), `http://${req.headers.host}`);

        let search = url.searchParams.get("search") || kDefaultSearchQuery;

        let page = Number(url.searchParams.get("page") ?? kDefaultQueryPage);
        page = !isNaN(page) ? page : kDefaultQueryPage;

        let count = Number(url.searchParams.get("count") ?? kDefaultQueryCount);
        count = !isNaN(count) ? count : kDefaultQueryCount;
        count = Math.min(Math.max(0, count), kDefaultMaxQueryCount);

        let isActive = parseBoolean(req.query.isActive);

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

        let types = Object.values($Enums.TransactionType);
        let selectedTypes = parseEnumList(String(req.query.type), types);

        let searchOrderBy: ArrangeBy = "created";
        if (url.searchParams.has("by")) {
            let searchParamValue = url.searchParams.get("by") || "";
            searchOrderBy = ["status", "note"].includes(searchParamValue)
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

        let orderBy: QueryOrderByObject = {
            [searchOrderBy]: searchOrder,
        };

        let whereClause: Prisma.PaymentTransactionsFindManyArgs["where"] = {};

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

            let matchingTypes = types.filter((type) =>
                type.toLowerCase().includes(search.toLowerCase()),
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
                whereClause.OR.push({ status: { in: matchingStatuses } });
            }

            if (matchingTypes.length > 0) {
                whereClause.OR.push({ type: { in: matchingTypes } });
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

AdminTransactionRoute.get(
    "/stats",
    asyncHandler(async (req, res) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let period = Number(req.query.period);

        let whereClause: Prisma.PaymentTransactionsAggregateArgs["where"] = {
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

        let [confirmed, pending, userCount] = await prismaClient.$transaction([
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
            prismaClient.users.count({
                where: { isActive: true, isDeleted: false },
            }),
        ]);

        let noOfMonths = period === 2026 ? 4n : 12n;
        let confirmedAmount = parseMoneyAmount(confirmed._sum.amount ?? 0n);
        let pendingAmount = parseMoneyAmount(pending._sum.amount ?? 0n);
        let targetAmount =
            kDefaultMinimumContibutionAmount * BigInt(userCount) * noOfMonths;
        let remainingAmount =
            period === 2026
                ? 0n
                : targetAmount - (confirmedAmount ? confirmedAmount : 0n);

        let stats = {
            total: confirmedAmount ?? 0,
            stats: {
                confirmed: confirmedAmount ?? 0,
                pending: pendingAmount ?? 0,
                remaining: remainingAmount ?? 0,
                target: targetAmount ?? 0,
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

AdminTransactionRoute.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let now = new Date();

        let body = req.body ?? {};

        if (!body.memberId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MemberIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let member = await prismaClient.users.findFirst({
            where: {
                id: body.memberId,
            },
            select: { id: true },
        });

        if (!member) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MemberNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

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

        if (!body.period) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentPeriodMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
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

        let paymentExist = await prismaClient.paymentTransactions.findFirst({
            where: {
                userId: member.id,
                period: {
                    gte: start,
                    lte: end,
                },
                status: { not: $Enums.TransactionStatus.REJECTED },
            },
            select: { id: true, status: true },
        });

        if (paymentExist) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentAlreadyExist,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let newPayment = await prismaClient.paymentTransactions.create({
            data: {
                bankAccountId: bankAccountId,
                userId: member.id,
                status: $Enums.TransactionStatus.CONFIRMED,
                type: $Enums.TransactionType.DEPOSIT,
                amount: amount,
                note: body.note,
                source: $Enums.TransactionSource.Admin,
                attachmentUrl: body.attachmentUrl,
                period: period,
                depositedAt: body.depositedAt
                    ? new Date(body.depositedAt)
                    : now,
                reviewedById: userId,
                reviewedAt: now,
            },
            select: $Types.paymentTransactions,
        });

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(newPayment),
                undefined,
            ),
        );
    }),
);

AdminTransactionRoute.delete(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
    }),
);

AdminTransactionRoute.use("/", AdminTransactionIDRoute);

export default AdminTransactionRoute;
