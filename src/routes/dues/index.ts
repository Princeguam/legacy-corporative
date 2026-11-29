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
} from "../../utilites/index.js";
import bcrypt from "bcrypt";
import humps from "humps";
import { addDays, endOfMonth, startOfMonth } from "date-fns";
import { auth } from "../../middleware/index.js";
import DuesIDRoute from "./[duesId]/index.js";

const DuesRoute = express.Router();

DuesRoute.use(auth());

type ArrangeBy = "created" | "name" | "description";

type ArrangeOrder = "asc" | "desc";

interface DuesRequestBody {
    bankAccountId: number;
    duesTypeId: number;
    // amount: bigint;
    // note: string | null;
    attachmentUrl: string;
    period: Date;
    depositedAt: Date | null;
}

DuesRoute.get(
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
            searchOrderBy = ["name", "created", "description"].includes(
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

        let whereClause: Prisma.DueTypesFindManyArgs["where"] = {
            isActive: true,
        };

        if (from || to) {
            whereClause.dueDate = {};
            if (from) whereClause.dueDate.gte = from;
            if (to) whereClause.dueDate.lte = to;
        }

        if (selectedStatuses.length > 0) {
            whereClause.payments = {
                some: { status: { in: selectedStatuses } },
            };
        }

        if (search) {
            let matchingStatuses = statuses.filter((status) =>
                status.toLowerCase().includes(search.toLowerCase()),
            );
            whereClause.OR = [
                {
                    name: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
                {
                    description: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
                {
                    payments: {
                        some: {
                            note: {
                                contains: search,
                                mode: "insensitive",
                            },
                        },
                    },
                },
            ];

            if (matchingStatuses.length > 0) {
                whereClause.OR.push({
                    payments: { some: { status: { in: matchingStatuses } } },
                });
            }
        }

        let [totalItems, duesTransactions] = await prismaClient.$transaction([
            prismaClient.dueTypes.count({ where: whereClause }),
            prismaClient.dueTypes.findMany({
                where: whereClause,
                ...(!getAllRecord && {
                    skip: getSkippedPrismaValue(page, count),
                    take: count,
                }),
                orderBy,
                select: {
                    ...$Types.duesTypes,
                    payments: {
                        where: {
                            userId: userId,
                        },
                        select: $Types.paymentTransactions,
                    },
                },
            }),
        ]);

        let pageData = humps.camelizeKeys(
            duesTransactions.map(({ payments, ...otherData }) => ({
                ...otherData,
                payment: payments.map((payment) => ({
                    ...payment,
                })),
            })),
        );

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

DuesRoute.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let now = new Date();

        let body: DuesRequestBody = req.body;

        let user = await prismaClient.users.findFirst({
            where: {
                id: userId,
            },
            select: {
                fullName: true,
            },
        });

        if (!body.bankAccountId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.BankAccountIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!body.duesTypeId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.DuesIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        // if (!body.amount) {
        //     let { statusCode, message, errorCode } = HandleServerError(
        //         ErrorType.AmountMissing,
        //     );
        //     res.status(statusCode).json(
        //         sendResponse(false, message, undefined, errorCode),
        //     );
        //     return;
        // }
        // let amount = parseMoneyAmount(body.amount, 0n);
        // if (!amount) {
        //     let { statusCode, message, errorCode } = HandleServerError(
        //         ErrorType.AmountMissing,
        //     );
        //     res.status(statusCode).json(
        //         sendResponse(false, message, undefined, errorCode),
        //     );
        //     return;
        // }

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

        let [bankAccountExist, duesExist] = await Promise.all([
            prismaClient.bankAcconts.findFirst({
                where: {
                    id: body.bankAccountId,
                },
                select: { id: true },
            }),
            prismaClient.dueTypes.findFirst({
                where: {
                    id: body.duesTypeId,
                },
                select: {
                    id: true,
                    name: true,
                    description: true,
                    amount: true,
                },
            }),
        ]);

        if (!bankAccountExist) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.BankAccountNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!duesExist) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.DuesNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let duesTransaction = await prismaClient.$transaction(async (tx) => {
            let dues = await tx.paymentTransactions.create({
                data: {
                    bankAccountId: bankAccountExist.id,
                    duesTypeId: duesExist.id,
                    userId: userId,
                    status: $Enums.TransactionStatus.PENDING,
                    type: $Enums.TransactionType.DUES,
                    amount: duesExist.amount,
                    currency: "NGN",
                    note: `${user?.fullName} paid for ${duesExist.name} on ${body.depositedAt?.toISOString().slice(0, 9)}`,
                    source: $Enums.TransactionSource.User,
                    attachmentUrl: body.attachmentUrl,
                    period: body.period,
                    depositedAt: body.depositedAt ?? now,
                },
                select: {
                    ...$Types.paymentTransactions,
                    dues: {
                        select: $Types.duesTypes,
                    },
                },
            });

            let adminIds = await getActiveAdminIds(tx);

            for (let adminId of adminIds) {
                await tx.notifications.create({
                    data: {
                        userId: adminId,
                        type: $Enums.NotificationType.Dues,
                        title: kNotificationTitle.Dues.DuesPaymentSubmtted,
                        body: `A dues payment of ${(dues.amount + 1n) / 100n} (${duesExist.name}) has been submitted by ${user?.fullName}. Click to review the transaction`,
                    },
                });
            }

            return tx.dueTypes.findFirst({
                where: {
                    payments: {
                        some: {
                            id: dues.id,
                            userId: userId,
                        },
                    },
                },
                select: {
                    ...$Types.duesTypes,
                    payments: {
                        select: $Types.paymentTransactions,
                    },
                },
            });
        });

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(duesTransaction),
                undefined,
            ),
        );
    }),
);

DuesRoute.use("/", DuesIDRoute);

export default DuesRoute;
