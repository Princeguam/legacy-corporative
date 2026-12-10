import { google } from "googleapis";
import { v4 as uuidv4 } from "uuid";
interface AttendeesEmail {
    email: string;
}

export interface MeetingPayload {
    title: string;
    description: string;
    startAt: string;
    endAt: string;
    attendees: AttendeesEmail[];
}

export interface MeetingUpdatePayload extends Omit<
    MeetingPayload,
    "attendees"
> {
    eventId: string;
}

export interface MeetingResponse {
    meetingUrl: string;
    status: string | null | undefined;
    eventId: string;
}

let GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
let GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
let GOOGLE_CLIENT_REDIRECT_URL = process.env.GOOGLE_CLIENT_REDIRECT_URL;

if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_REDIRECT_URL || !GOOGLE_CLIENT_SECRET) {
    throw new Error("ENV NOT LOADED");
}

function getCalendar(refreshToken: string) {
    const client = new google.auth.OAuth2(
        GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET,
        GOOGLE_CLIENT_REDIRECT_URL,
    );

    client.setCredentials({ refresh_token: refreshToken });
    return google.calendar({ version: "v3", auth: client });
}

export async function createMeeting(
    refreshToken: string,
    payload: MeetingPayload,
): Promise<MeetingResponse> {
    let calendar = getCalendar(refreshToken);

    try {
        let { data } = await calendar.events.insert({
            calendarId: "primary",
            conferenceDataVersion: 1,
            sendUpdates: "all",
            requestBody: {
                summary: payload.title,
                description: payload.description,
                start: {
                    dateTime: payload.startAt,
                    timeZone: "Africa/Lagos",
                },
                end: { dateTime: payload.endAt, timeZone: "Africa/Lagos" },
                attendees: payload.attendees,
                conferenceData: {
                    createRequest: {
                        requestId: uuidv4(),
                        conferenceSolutionKey: { type: "hangoutsMeet" },
                    },
                },
            },
        });

        if (!data.id || !data.hangoutLink) {
            throw new Error("Google Calendar returned no event ID");
        }

        return {
            eventId: data.id,
            meetingUrl: data.hangoutLink,
            status: data.status,
        };
    } catch (err: any) {
        throw err;
    }
}

export async function updateMeeting(
    refreshToken: string,
    payload: MeetingUpdatePayload,
) {
    let calendar = getCalendar(refreshToken);

    try {
        let { data } = await calendar.events.patch({
            calendarId: "primary",
            eventId: payload.eventId,
            sendUpdates: "all",
            requestBody: {
                summary: payload.title,
                description: payload.description,
                start: {
                    dateTime: payload.startAt,
                    timeZone: "Africa/Lagos",
                },
                end: { dateTime: payload.endAt, timeZone: "Africa/Lagos" },
            },
        });

        if (!data.id) {
            throw new Error("Google Calendar returned no event ID");
        }

        return {
            eventId: data.id,
            status: data.status,
        };
    } catch (err: any) {
        throw err;
    }
}

export async function deleteMeeting(refreshToken: string, eventId: string) {
    let calendar = getCalendar(refreshToken);

    try {
        let response = await calendar.events.delete({
            calendarId: "primary",
            eventId: eventId,
        });

        if (!response) {
            throw new Error("Google Calendar returned no event ID");
        }

        if (response.status !== 204) {
            throw new Error("Error Deleting Event");
        }

        return {
            status: true,
        };
    } catch (err: any) {
        throw err;
    }
}
