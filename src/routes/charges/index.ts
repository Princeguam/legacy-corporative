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
    formatKoboToNaira,
} from "../../utilites/index.js";
import bcrypt from "bcrypt";
import humps from "humps";
import { auth } from "../../middleware/index.js";

const ChargeRoute = express.Router();

ChargeRoute.use(auth());

type ArrangeBy = "status" | "created" | "description";

type ArrangeOrder = "asc" | "desc";

interface ChargesRequestBody {
    chargeId: number;
    bankAccountId: number;
    attachmentUrl: string;
    period: Date;
}

ChargeRoute.get(
    "/",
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

        let statuses = Object.values($Enums.ChargeStatus);
        let selectedStatuses = parseEnumList(
            String(req.query.status),
            statuses,
        );
        let reasons = Object.values($Enums.ChargeReason);
        let selectedReasons = parseEnumList(String(req.query.status), statuses);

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

        let whereClause: Prisma.ChargesFindManyArgs["where"] = {
            userId: userId,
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
                    description: {
                        contains: search,
                        mode: "insensitive",
                    },
                },
                {
                    meeting: {
                        title: {
                            contains: search,
                            mode: "insensitive",
                        },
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
                    status: { in: matchingStatuses },
                });
            }
        }

        let [totalItems, charges] = await prismaClient.$transaction([
            prismaClient.charges.count({ where: whereClause }),
            prismaClient.charges.findMany({
                where: whereClause,
                ...(!getAllRecord && {
                    skip: getSkippedPrismaValue(page, count),
                    take: count,
                }),
                orderBy,
                select: {
                    ...$Types.duesTypes,
                    payments: {
                        select: $Types.paymentTransactions,
                    },
                },
            }),
        ]);

        let pageData = humps.camelizeKeys(charges);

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

ChargeRoute.post(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);

        let body: ChargesRequestBody = req.body;

        let user = await prismaClient.users.findFirst({
            where: {
                id: userId,
            },
            select: { id: true, fullName: true, email: true, phoneNo: true },
        });

        if (!body.chargeId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.ChargeIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }
        if (!body.bankAccountId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.ChargeIDMissing,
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
        let charge = await prismaClient.charges.findFirst({
            where: {
                userId: userId,
                id: body.chargeId,
            },
            select: $Types.charges,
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
        let bankAccount = await prismaClient.bankAcconts.findFirst({
            where: {
                id: body.bankAccountId,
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

        let transact = await prismaClient.$transaction(async (tx) => {
            let chargePayment = await tx.paymentTransactions.create({
                data: {
                    bankAccountId: bankAccount.id,
                    chargeId: charge.id,
                    userId: userId,
                    status: $Enums.TransactionStatus.PENDING,
                    type: $Enums.TransactionType.FINE_PAYMENT,
                    amount: charge.amount,
                    note: `charge payment for ${user?.fullName}`,
                    source: $Enums.TransactionSource.User,
                    attachmentUrl: body.attachmentUrl,
                    period: charge.period ?? body.period,
                },
                select: {
                    ...$Types.paymentTransactions,
                    charge: {
                        select: $Types.charges,
                    },
                },
            });

            let adminIds = await getActiveAdminIds(tx);

            for (let adminId of adminIds) {
                await tx.notifications.create({
                    data: {
                        userId: adminId,
                        type: $Enums.NotificationType.Fine,
                        title: kNotificationTitle.Charges
                            .ChargesPaymentSubmitted,
                        body: `A charge payment of ${formatKoboToNaira(chargePayment.amount)} has been submitted by ${chargePayment.depositedBy.fullName}. Click to review the transaction`,
                    },
                });
            }

            return chargePayment;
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

export default ChargeRoute;
