import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import OpenAI from 'openai';
import request = require('supertest');
import { OpenAIController } from './openai.controller';
import { OpenAIService } from './openai.service';

jest.mock('openai');

describe('POST /open-ai/chat', () => {
    let app: INestApplication;
    const create = jest.fn();

    beforeAll(async () => {
        (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
            chat: { completions: { create } },
        }));
        const module = await Test.createTestingModule({
            controllers: [OpenAIController],
            providers: [OpenAIService, { provide: ConfigService, useValue: { get: () => 'test-key' } }],
        }).compile();
        app = module.createNestApplication();
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(console, 'error').mockImplementation(() => {});
        await app.init();
    });

    beforeEach(() => create.mockReset());

    afterAll(async () => {
        await app?.close();
        jest.restoreAllMocks();
    });

    it('uses Luna in JSON mode by default and returns the model content unchanged', async () => {
        const content = '{"reply":"こんにちは"}';
        create.mockResolvedValue({ choices: [{ message: { content } }] });

        await request(app.getHttpServer()).post('/open-ai/chat')
            .send({ system: 'Reply as a JSON object.', user: 'こんにちは' })
            .expect(201)
            .expect(content);

        expect(create).toHaveBeenCalledTimes(1);
        expect(create).toHaveBeenCalledWith({
            model: 'gpt-6-luna',
            reasoning_effort: 'none',
            messages: [
                { role: 'system', content: 'Reply as a JSON object.' },
                { role: 'user', content: 'こんにちは' },
            ],
            response_format: { type: 'json_object' },
        });
        expect(create.mock.calls[0][0].max_completion_tokens).toBeUndefined();
    });

    it('preserves text mode and maps caller options to the current API parameters', async () => {
        create.mockResolvedValue({ choices: [{ message: { content: 'Hello' } }] });

        await request(app.getHttpServer()).post('/open-ai/chat').send({
            system: 'Reply in plain text.',
            user: 'Hello',
            responseFormat: 'text',
            temperature: 0,
            topP: 1,
            maxTokens: 150,
            presencePenalty: 0,
            frequencyPenalty: 0,
        }).expect(201).expect('Hello');

        const [params] = create.mock.calls[0];
        expect(params).toMatchObject({
            response_format: { type: 'text' },
            temperature: 0,
            top_p: 1,
            max_completion_tokens: 150,
            presence_penalty: 0,
            frequency_penalty: 0,
        });
        expect(params).not.toHaveProperty('max_tokens');
    });

    it('returns the existing upstream-error response when the model request fails', async () => {
        create.mockRejectedValue(new Error('upstream failure'));

        await request(app.getHttpServer()).post('/open-ai/chat')
            .send({ system: 'Reply in plain text.', user: 'Hello', responseFormat: 'text' })
            .expect(400)
            .expect(({ body }) => expect(body.message).toBe('Failed to get response from OpenAI.'));
    });
});
