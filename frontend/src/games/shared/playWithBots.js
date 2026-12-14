// Computer seats use neutral seat names AND an explicit disclosure.
export const computerName=seat=>`Player ${seat} (CPU)`;
export const seatLabel=p=>p.computer?`${p.name} (CPU)`:p.name;
export const computerDisclosure='If no human fills a seat within 15 seconds, a computer-controlled player (CPU) fills it. Free match; no wallet change.';
