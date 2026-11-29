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
    kNotificationTitle,
} from "../..../../../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    generatJwtToken,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    toId,
    parseDateRangeValue,
    parseEnumList,
    formatKoboToNaira,
} from "../../../../utilites/index.js";
import humps from "humps";

const AdminDuesIDRoute = express.Router();

type ArrangeBy = "status" | "created" | "note";

type ArrangeOrder = "asc" | "desc";

AdminDuesIDRoute.get(
    "/:duesTypeId",
    asyncHandler(async (req: Request, res: Response) => {
        let duesTypeId = toId(req.params.duesTypeId);

        if (!duesTypeId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.DuesIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let dues = await prismaClient.dueTypes.findFirst({
            where: {
                id: duesTypeId,
            },
            select: $Types.duesTypes,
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

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(dues),
                undefined,
            ),
        );
    }),
);

AdminDuesIDRoute.get(
    "/:duesTypeId/payments",
    asyncHandler(async (req: Request, res: Response) => {
        let duesTypeId = toId(req.params.duesTypeId);

        if (!duesTypeId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.DuesIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let dues = await prismaClient.dueTypes.findFirst({
            where: {
                id: duesTypeId,
            },
            select: $Types.duesTypes,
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
            type: $Enums.TransactionType.DUES,
            duesTypeId: duesTypeId,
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

AdminDuesIDRoute.put(
    "/:duesTypeId/payment/:transactionId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let duesTypeId = toId(req.params.duesTypeId);
        let transactionId = toId(req.params.transactionId);
        let now = new Date();

        let body = req.body;

        if (!duesTypeId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.DuesIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!transactionId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let dues = await prismaClient.dueTypes.findFirst({
            where: {
                id: duesTypeId,
            },
            select: $Types.duesTypes,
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

        let payment = await prismaClient.paymentTransactions.findFirst({
            where: {
                id: transactionId,
                duesTypeId: duesTypeId,
                type: $Enums.TransactionType.DUES,
            },
            select: $Types.paymentTransactions,
        });

        if (!payment) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (
            payment.status !== $Enums.TransactionStatus.PENDING ||
            payment.reviewedById
        ) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.PaymentUpdateConflict,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let isAccepted = parseBoolean(body.isAccepted) ? true : false;

        let transact = await prismaClient.$transaction(async (tx) => {
            let updated = await tx.paymentTransactions.update({
                where: {
                    id: payment.id,
                },
                data: {
                    status: isAccepted
                        ? $Enums.TransactionStatus.CONFIRMED
                        : $Enums.TransactionStatus.REJECTED,
                    reviewedById: userId,
                    reviewedAt: now,
                },
                select: $Types.paymentTransactions,
            });

            await tx.notifications.create({
                data: {
                    userId: payment.userId,
                    type: isAccepted
                        ? $Enums.NotificationType.Deposit_Approved
                        : $Enums.NotificationType.Deposit_Rejected,
                    title: isAccepted
                        ? kNotificationTitle.Dues.DuesPaymentApproved
                        : kNotificationTitle.Dues.DuesPaymentRejected,
                    body: `Your dues of ${formatKoboToNaira(updated.amount)} has been ${isAccepted ? "accepted" : "rejected"}`,
                },
            });

            return updated;
        });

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

export default AdminDuesIDRoute;
