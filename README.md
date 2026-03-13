# Frontier Focus Group

Synthetic focus group simulator powered by Gemini on the server side.

## What it does

- Takes a target demographic, product concept, research objective, tone, participant count, discussion depth, and optional reference material.
- Generates a cast of plausible customer personas.
- Runs a structured multi-round simulated discussion among those personas.
- Synthesizes themes, barriers, message advice, and product actions.
- Lets Gemini inspect public website URLs and public image URLs with URL context, plus local uploaded images.

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Provide a Gemini API key with either:

   - `GEMINI_API_KEY` in the environment
   - `gemini_apkey.txt` in the project root

3. Start the app:

   ```bash
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000)

## Configuration

- `GEMINI_MODEL` defaults to `gemini-3.1-pro-preview`

## Notes

- Website and image URLs must be publicly reachable for Gemini URL context.
- Local image uploads are sent as inline multimodal input.
